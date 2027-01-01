import { today } from "./dates";
import {
  convert,
  zero,
  stamp,
  type Fill,
  type Journal,
  type Currency,
} from "./records";
import { report } from "./report";
import type { Exit, Position } from "./positions";

export const dayOf = (f: Fill) => today(new Date(f.at));
export function local(at: string) {
  const d = new Date(at);
  return today(d) + "T" + d.toTimeString().slice(0, 8);
}
export function timestamp(input: string, original?: string) {
  if (original && local(original) === input) return original;
  const d = new Date(input);
  if (
    !input ||
    !Number.isFinite(d.getTime()) ||
    !local(d.toISOString()).startsWith(input)
  )
    throw Error("Choose a valid local date and time.");
  return d.toISOString();
}
export function groups(j: Journal, result: ReturnType<typeof report>) {
  const lookup = new Map(j.fills.map((f) => [f.id, f]));
  const exits = new Map<string, Exit[]>();
  const positions: Position[] = [...result.positions];
  for (const exit of result.exits) {
    if (exit.closed) positions.push(exit.closed);
    if (!exits.has(exit.positionId)) exits.set(exit.positionId, []);
    exits.get(exit.positionId)!.push(exit);
  }
  return positions.map((position) => {
    const entries = position.entries.map((e) => lookup.get(e.fillId)!);
    const matches = exits.get(position.id) ?? [];
    const fills = [...entries, ...matches.map((e) => e.fill)].sort((a, b) =>
      stamp(a.at).localeCompare(stamp(b.at)),
    );
    return {
      position,
      entries,
      exits: matches,
      fills,
      direction: entries[0].side === "buy" ? "Long" : "Short",
      closed: matches.at(-1)?.closed,
    };
  });
}
export type Trade = ReturnType<typeof groups>[number];
export function strategyTags(t: Trade) {
  const tags = [
    ...new Set(t.entries[0].tags?.map((tag) => tag.trim()).filter(Boolean)),
  ];
  return tags.length ? tags : [""];
}
export function matchesTrade(
  t: Trade,
  symbol: string,
  direction: string,
  tag: string | null,
) {
  return (
    (!symbol ||
      t.position.instrument.contract.toUpperCase() ===
        symbol.trim().toUpperCase()) &&
    (!direction || t.direction === direction) &&
    (tag === null || strategyTags(t).includes(tag))
  );
}
export function daily(
  j: Journal,
  date: string,
  currency: Currency,
  account: string,
  symbol: string,
  direction: string,
  tag: string | null = null,
) {
  // Preserve prior partial exits for the detail view without showing later activity.
  const history = {
    ...j,
    fills: j.fills.filter((f) => dayOf(f) <= date),
    capital: j.capital.filter((c) => today(new Date(c.at)) <= date),
  };
  const result = report(history, { currency, account });
  const trades = groups(j, result).filter(
    (t) =>
      (!t.closed || dayOf(t.exits.at(-1)!.fill) === date) &&
      matchesTrade(t, symbol, direction, tag),
  );
  const ids = new Set(trades.map((t) => t.position.id));
  const exits = result.exits.filter(
    (e) => ids.has(e.positionId) && dayOf(e.fill) === date,
  );
  let fees = zero;
  for (const t of trades) {
    t.entries.forEach((f, index) => {
      if (dayOf(f) === date)
        fees = fees.plus(
          convert(
            t.position.entries[index].fees,
            f.instrument.currency,
            currency,
          ),
        );
    });
  }
  for (const e of exits)
    fees = fees.plus(convert(e.exitFees, e.fill.instrument.currency, currency));
  return { trades, fees, exits };
}
export function replaceTrade(
  j: Journal,
  previous: Trade | undefined,
  fills: Fill[],
) {
  const remove = new Set(previous?.fills.map((f) => f.id));
  const next = {
    ...j,
    fills: [...j.fills.filter((f) => !remove.has(f.id)), ...fills],
  };
  const result = report(next);
  if (!fills.length) return { next };
  const trade = groups(next, result).find((t) => t.position.id === fills[0].id);
  const own = new Set(fills.map((f) => f.id));
  if (
    !trade ||
    trade.fills.length !== fills.length ||
    trade.fills.some((f) => !own.has(f.id)) ||
    trade.entries.some((f) => f.side !== fills[0].side) ||
    result.exits.some(
      (e) => own.has(e.fill.id) && e.positionId !== trade.position.id,
    ) ||
    trade.exits.some((e) => !e.quantity.eq(e.fill.quantity))
  ) {
    throw Error(
      "This overlaps another position or exits more than the open size. Check quantities and times.",
    );
  }
  return { next, trade };
}
export function validateOrder(entries: Fill[], exits: Fill[]) {
  const times = entries.map((f) => stamp(f.at));
  if (
    times.some((t) => t < times[0]) ||
    exits.some((f) => stamp(f.at) < times[0])
  )
    throw Error("Entry must come before subsequent fills.");
}
