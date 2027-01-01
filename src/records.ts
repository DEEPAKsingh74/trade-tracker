import Decimal from "decimal.js";
export const D = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});
export const zero = new D(0);
export type Currency = "INR" | "USD";
export type Account = { id: string; name: string };
export type Instrument = Readonly<{
  id: string;
  market: string;
  contract: string;
  unit: "unit" | "lot" | "contract";
  size: string;
  pointValue: string;
  currency: string;
  payoff: string;
}>;
type Event = { id: string; account: string; at: string; note?: string };
export type Fill = Event & {
  instrument: Instrument;
  side: "buy" | "sell";
  quantity: string;
  price: string;
  charges: string;
  source: "manual" | "delta";
  sl?: string;
  tp?: string;
  tags?: string[];
  delta?: {
    order: string;
    batch: string;
    gross: string;
    net: string;
    cashflow?: string;
    remaining: string;
    status: string;
    stop?: string;
  };
};
export type Capital = Event & {
  kind: "opening" | "deposit" | "withdrawal" | "transfer";
  amount: string;
  currency: string;
  destination?: string;
};
export type Journal = {
  accounts: Account[];
  fills: Fill[];
  capital: Capital[];
};

export function positive(value: string, allowZero = false) {
  if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value))
    throw Error("Enter a valid decimal amount.");
  const n = new D(value);
  if (!allowZero && n.isZero())
    throw Error("Amount, quantity, size and price must be positive.");
  return n;
}
export function convert(n: Decimal, from: string, to: Currency) {
  if (to !== "INR" && to !== "USD")
    throw Error("Unsupported reporting currency.");
  if (from === "INR") return to === "USD" ? n.div(85) : n;
  if (from === "USD") return to === "INR" ? n.mul(85) : n;
  throw Error("Review unsupported currency " + from + ". Totals withheld.");
}
export function stamp(at: string) {
  const m = at.match(
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,9}))?(?:Z|[+-]\d\d:\d\d)$/,
  );
  const ms = Date.parse(at);
  if (
    !m ||
    !Number.isFinite(ms) ||
    new Date(m[1]).toISOString().slice(0, 10) !== m[1]
  )
    throw Error("Use a valid timestamp with a time zone.");
  return new Date(ms).toISOString().slice(0, 19) + (m[3] ?? "").padEnd(9, "0");
}
export function events(j: Journal) {
  const accounts = new Set<string>(),
    ids = new Set<string>();
  for (const a of j.accounts) {
    if (!a.id.trim() || accounts.has(a.id))
      throw Error("Missing or duplicate account.");
    accounts.add(a.id);
  }
  return [...j.capital, ...j.fills]
    .map((event) => {
      if (!event.id.trim() || ids.has(event.id))
        throw Error("Missing or duplicate event ID.");
      ids.add(event.id);
      if (
        "kind" in event &&
        !["opening", "deposit", "withdrawal", "transfer"].includes(event.kind)
      )
        throw Error("Unknown capital event.");
      if (!accounts.has(event.account)) throw Error("Unknown account.");
      if (
        "kind" in event &&
        event.kind === "transfer" &&
        (!event.destination ||
          !accounts.has(event.destination) ||
          event.destination === event.account)
      )
        throw Error("Choose a different destination account.");
      return { event, time: stamp(event.at) };
    })
    .sort((a, b) =>
      a.time === b.time
        ? a.event.id < b.event.id
          ? -1
          : 1
        : a.time < b.time
          ? -1
          : 1,
    )
    .map((row) => row.event);
}
