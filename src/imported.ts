import { convert, D, type Fill, type Journal, type Currency } from "./records";

// Keep source values in the encrypted file. Match fills in one unit across exports.
export function inCurrency(f: Fill, to: Currency): Fill {
  const from = f.instrument.currency;
  if (from === to) return f;
  const money = (s: string) => convert(new D(s), from, to).toFixed();
  return {
    ...f,
    instrument: { ...f.instrument, currency: to },
    price: money(f.price),
    charges: money(f.charges),
    sl: f.sl === undefined ? undefined : money(f.sl),
    tp: f.tp === undefined ? undefined : money(f.tp),
    delta: f.delta && {
      ...f.delta,
      gross: money(f.delta.gross),
      net: money(f.delta.net),
      cashflow:
        f.delta.cashflow === undefined ? undefined : money(f.delta.cashflow),
      stop: f.delta.stop === undefined ? undefined : money(f.delta.stop),
    },
  };
}

export function importedJournal(j: Journal): Journal {
  return {
    accounts: j.accounts,
    capital: [],
    fills: j.fills
      .filter((f) => f.source === "delta")
      .map((f) => inCurrency(f, "INR")),
  };
}
