import type Decimal from "decimal.js";
import { today } from "./dates";
import { Book, unrealized, type Exit } from "./positions";
import {
  D,
  convert,
  events,
  positive,
  zero,
  type Journal,
  type Currency,
} from "./records";

export function ratio(value: Decimal | null, reason: string, suffix = "") {
  return value === null
    ? { value, text: "—", reason }
    : { value, text: value.toFixed(2) + suffix, reason: "" };
}
export function statistics(exits: Exit[], currency: Currency) {
  let realized = zero,
    peak = zero,
    drawdown = zero,
    largestWin = zero,
    largestLoss = zero,
    gains = zero,
    losses = zero,
    totalR = zero;
  let wins = 0,
    lossCount = 0,
    flat = 0,
    covered = 0,
    run = 0,
    longestWin = 0,
    longestLoss = 0;
  for (const e of exits) {
    const fx = (value: Decimal) =>
      convert(value, e.fill.instrument.currency, currency);
    realized = realized.plus(fx(e.net));
    peak = D.max(peak, realized);
    drawdown = D.max(drawdown, peak.minus(realized));
    const p = e.closed;
    if (!p) continue;
    const net = fx(p.net).toDecimalPlaces(2);
    if (net.gt(0)) {
      wins++;
      largestWin = D.max(largestWin, net);
      gains = gains.plus(net);
      run = Math.max(run, 0) + 1;
    } else if (net.lt(0)) {
      lossCount++;
      largestLoss = D.max(largestLoss, net.abs());
      losses = losses.minus(net);
      run = Math.min(run, 0) - 1;
    } else {
      flat++;
      run = 0;
    }
    longestWin = Math.max(run, longestWin);
    longestLoss = Math.max(-run, longestLoss);
    if (p.rMultiple) {
      covered++;
      totalR = totalR.plus(p.rMultiple);
    }
  }
  const closed = wins + lossCount + flat;
  const percent = (n: number) =>
    ratio(
      closed ? new D(n).mul(100).div(closed) : null,
      "No closed trades",
      "%",
    );
  return {
    realized,
    drawdown,
    closed,
    wins,
    lossCount,
    flat,
    gains,
    losses,
    largestWin: ratio(wins ? largestWin : null, "No wins"),
    largestLoss: ratio(lossCount ? largestLoss : null, "No losses"),
    averageWin: ratio(wins ? gains.div(wins) : null, "No wins"),
    averageLoss: ratio(lossCount ? losses.div(lossCount) : null, "No losses"),
    longestWin,
    longestLoss,
    winRate: percent(wins),
    lossRate: percent(lossCount),
    expectancy: ratio(
      closed ? gains.minus(losses).div(closed) : null,
      "No closed trades",
    ),
    profitFactor: ratio(
      losses.gt(0) ? gains.div(losses) : null,
      "No losing trades",
    ),
    covered,
    coverage: percent(covered),
    totalR: ratio(covered ? totalR : null, "No complete initial risk"),
    averageR: ratio(
      covered ? totalR.div(covered) : null,
      "No complete initial risk",
    ),
  };
}
type Options = {
  period?: string;
  currency?: Currency;
  account?: string;
  symbol?: string;
  marks?: ReadonlyMap<string, string>;
};
// Omit period for the entire journal. Otherwise use the device-local YYYY-MM or YYYY-MM-DD.
export function report(
  j: Journal,
  { period = "", currency = "INR", account, symbol, marks }: Options = {},
) {
  const book = new Book(),
    exits: Exit[] = [];
  const ledger: {
    id: string;
    at: string;
    balance: Decimal;
    change: Decimal;
  }[] = [];
  const seen = new Set<string>();
  let balance = zero,
    opening = zero,
    initial = zero,
    deposits = zero,
    withdrawals = zero,
    transfers = zero,
    gross = zero,
    fees = zero;
  let funded = false,
    base = zero,
    factor = new D(1),
    invalid = false,
    hasFills = false;
  function compound() {
    if (!hasFills) return;
    if (base.lte(0)) invalid = true;
    else factor = factor.mul(balance.div(base));
    hasFills = false;
  }
  for (const e of events(j)) {
    const day = today(new Date(e.at)).slice(0, period.length);
    if (day > period) break;
    const inside = day === period;
    const incoming =
      "kind" in e && e.kind === "transfer" && e.destination === account;
    if (account && e.account !== account && !incoming) continue;
    const before = balance;
    if (inside && balance.gt(0)) funded = true;
    if ("kind" in e) {
      if (e.kind === "opening" && seen.has(e.account))
        throw Error("Opening balance must be the first event for an account.");
      const amount = convert(
        positive(e.amount, e.kind === "opening"),
        e.currency,
        currency,
      );
      const flow =
        e.kind === "withdrawal"
          ? amount.neg()
          : e.kind === "transfer"
            ? !account
              ? zero
              : incoming
                ? amount
                : amount.neg()
            : amount;
      if (inside && !flow.isZero()) {
        compound();
        if (e.kind === "opening") initial = initial.plus(flow);
        if (e.kind === "deposit") deposits = deposits.plus(flow);
        if (e.kind === "withdrawal") withdrawals = withdrawals.minus(flow);
        if (e.kind === "transfer") transfers = transfers.plus(flow);
      }
      balance = balance.plus(flow);
      if (!flow.isZero()) base = balance;
      if (e.kind === "transfer" && e.destination) seen.add(e.destination);
    } else {
      const exit = book.apply(e);
      const charge = convert(
        positive(e.charges, true),
        e.instrument.currency,
        currency,
      );
      const gain = convert(
        exit?.gross ?? zero,
        e.instrument.currency,
        currency,
      );
      balance = balance.plus(gain).minus(charge);
      if (inside) {
        gross = gross.plus(gain);
        fees = fees.plus(charge);
        // Even a fee-free entry needs a funded starting balance for this interval.
        hasFills = true;
        if (
          exit &&
          (!symbol ||
            e.instrument.contract.toUpperCase() === symbol.toUpperCase())
        )
          exits.push(exit);
      }
    }
    seen.add(e.account);
    if (!inside) {
      base = opening = balance;
    } else
      ledger.push({
        id: e.id,
        at: e.at,
        balance,
        change: balance.minus(before),
      });
  }
  compound();
  const returns = ratio(
    invalid || (!funded && balance.lte(0)) ? null : factor.minus(1).mul(100),
    "A positive starting balance is required",
    "%",
  );
  const positions = Array.from(book.active.values(), (p) => {
    const mark = marks?.get(p.id);
    return {
      ...p,
      unrealized:
        mark === undefined
          ? null
          : convert(unrealized(p, mark), p.instrument.currency, currency),
    };
  });
  return {
    currency,
    positions,
    exits,
    stats: statistics(exits, currency),
    ledger,
    capital: {
      opening,
      initial,
      deposits,
      withdrawals,
      transfers,
      contributions: initial.plus(deposits).minus(withdrawals).plus(transfers),
      gross,
      fees,
      booked: gross.minus(fees),
      balance,
      returns,
    },
  };
}
