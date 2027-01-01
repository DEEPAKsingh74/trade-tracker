import Decimal from "decimal.js";
import { D, positive, zero, type Fill, type Instrument } from "./records";

function terms(i: Instrument) {
  if (!["unit", "lot", "contract"].includes(i.unit))
    throw Error("Unknown quantity unit.");
  if (i.payoff !== "linear")
    throw Error(
      "Review unsupported payoff for " + i.contract + ". Totals withheld.",
    );
  if (!i.id.trim() || !i.contract.trim() || !i.market.trim())
    throw Error("Missing contract details.");
  // Point value is per underlying unit. Size expands one lot or contract exactly once.
  return positive(i.size).mul(positive(i.pointValue));
}
function plan(f: Fill, price: Decimal, direction: number, exposure: Decimal) {
  const sl = f.sl === undefined ? null : positive(f.sl);
  const tp = f.tp === undefined ? null : positive(f.tp);
  const distance = sl && price.minus(sl).mul(direction);
  const reward = tp && tp.minus(price).mul(direction);
  if (distance?.lte(0))
    throw Error("Initial SL is on the wrong side of entry.");
  if (reward?.lte(0)) throw Error("TP is on the wrong side of entry.");
  const source =
    distance && reward
      ? "provided"
      : !distance && !reward
        ? "assumed"
        : distance
          ? "missing TP"
          : "missing SL";
  return {
    source,
    sl,
    tp,
    risk: distance?.mul(exposure) ?? null,
    rewardPerRisk:
      distance && reward
        ? reward.div(distance)
        : source === "assumed"
          ? new D(3)
          : null,
  };
}
export type Position = {
  id: string;
  account: string;
  instrument: Instrument;
  quantity: Decimal;
  average: Decimal;
  remainingCost: Decimal;
  pendingFees: Decimal;
  net: Decimal;
  risk: Decimal | null;
  entries: {
    fillId: string;
    quantity: Decimal;
    fees: Decimal;
    plan: ReturnType<typeof plan>;
  }[];
};
export type Exit = {
  fill: Fill;
  positionId: string;
  quantity: Decimal;
  gross: Decimal;
  entryFees: Decimal;
  exitFees: Decimal;
  net: Decimal;
  closed?: Position & { rMultiple: Decimal | null };
};
function share(amount: Decimal, part: Decimal, total: Decimal) {
  return part.eq(total)
    ? amount
    : amount.mul(part).div(total).toDecimalPlaces(18, Decimal.ROUND_DOWN);
}
export class Book {
  active = new Map<string, Position>();
  apply(f: Fill): Exit | undefined {
    const i = f.instrument,
      multiplier = terms(i);
    const key = JSON.stringify([f.account, i.id]);
    const p = this.active.get(key);
    if (
      p &&
      (p.instrument.market !== i.market ||
        p.instrument.contract !== i.contract ||
        p.instrument.currency !== i.currency ||
        p.instrument.unit !== i.unit ||
        !terms(p.instrument).eq(multiplier))
    )
      throw Error("Contract terms changed while position was open.");
    if (f.side !== "buy" && f.side !== "sell")
      throw Error("Unknown trade side.");
    const direction = f.side === "buy" ? 1 : -1;
    const price = positive(f.price),
      qty = positive(f.quantity),
      fees = positive(f.charges, true);
    let remaining = qty,
      openingFees = fees,
      exit: Exit | undefined;
    if (p && p.quantity.mul(direction).lt(0)) {
      const held = p.quantity.abs(),
        matched = D.min(held, qty);
      // Carry the exact residual cost into the last exit when the average repeats.
      const cost = matched.eq(held) ? p.remainingCost : p.average.mul(matched);
      const gross = price
        .mul(matched)
        .minus(cost)
        .mul(-direction)
        .mul(multiplier);
      p.remainingCost = p.remainingCost.minus(cost);
      const entryFees = share(p.pendingFees, matched, held),
        exitFees = share(fees, matched, qty);
      const net = gross.minus(entryFees).minus(exitFees);
      exit = {
        fill: f,
        positionId: p.id,
        quantity: matched,
        gross,
        entryFees,
        exitFees,
        net,
      };
      p.net = p.net.plus(net);
      p.pendingFees = p.pendingFees.minus(entryFees);
      p.quantity = p.quantity.plus(matched.mul(direction));
      remaining = qty.minus(matched);
      openingFees = fees.minus(exitFees);
      if (p.quantity.isZero()) {
        exit.closed = { ...p, rMultiple: p.risk ? p.net.div(p.risk) : null };
        this.active.delete(key);
      }
    }
    if (remaining.gt(0)) {
      const pos: Position = this.active.get(key) ?? {
        id: f.id,
        account: f.account,
        instrument: { ...i },
        quantity: zero,
        average: zero,
        remainingCost: zero,
        pendingFees: zero,
        net: zero,
        risk: zero,
        entries: [],
      };
      const riskPlan = plan(f, price, direction, remaining.mul(multiplier));
      pos.entries.push({
        fillId: f.id,
        quantity: remaining,
        fees: openingFees,
        plan: riskPlan,
      });
      pos.risk =
        pos.risk && riskPlan.risk ? pos.risk.plus(riskPlan.risk) : null;
      const held = pos.quantity.abs();
      pos.remainingCost = pos.remainingCost.plus(price.mul(remaining));
      pos.average = pos.remainingCost.div(held.plus(remaining));
      pos.quantity = pos.quantity.plus(remaining.mul(direction));
      pos.pendingFees = pos.pendingFees.plus(openingFees);
      this.active.set(key, pos);
    }
    return exit;
  }
}
export function unrealized(p: Position, mark: string) {
  return positive(mark, true)
    .minus(p.average)
    .mul(p.quantity)
    .mul(terms(p.instrument));
}
