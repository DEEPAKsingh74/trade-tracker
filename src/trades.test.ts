import { expect, it } from "vitest";
import { daily, replaceTrade, timestamp, validateOrder } from "./trades";
import { empty } from "./vault";
import { statistics } from "./report";
import type { Fill, Journal } from "./records";
const original = empty().journal;
function fill(
  id: string,
  date: string,
  side: Fill["side"],
  quantity: string,
  price: string,
): Fill {
  return {
    id,
    account: "Main",
    at: timestamp(date + "T12:00:00"),
    side,
    quantity,
    price,
    charges: "1",
    source: "manual",
    instrument: {
      id: "demo",
      market: "demo",
      contract: "ABC",
      unit: "unit",
      size: "1",
      pointValue: "1",
      currency: "INR",
      payoff: "linear",
    },
  };
}
const start = "2026-01-31",
  middle = "2026-02-01",
  end = "2026-02-02";
const entry = fill("1", start, "buy", "4", "100");
const partial = fill("2", middle, "sell", "2", "110");
const exit = fill("3", end, "sell", "2", "95");
const review = (j: Journal, d: string) => daily(j, d, "INR", "", "", "");
it("keeps historical quantities and previous exit details without double counting", () => {
  const { next } = replaceTrade(original, undefined, [entry, partial, exit]);
  const a = review(next, start),
    b = review(next, middle),
    c = review(next, end);
  expect(a.trades[0].position.quantity.toString()).toBe("4");
  expect(a.exits).toHaveLength(0);
  expect(b.trades[0].position.quantity.toString()).toBe("2");
  expect(statistics(b.exits, "INR").closed).toBe(0);
  expect(c.trades[0].fills).toHaveLength(3);
  expect(c.fees.toString()).toBe("1");
  expect(statistics(c.exits, "INR").realized.toString()).toBe("-11.5");
  expect(statistics(c.exits, "INR").wins).toBe(1);
  expect(review(next, "2026-02-03").trades).toHaveLength(0);
});
it("updates old and new dates, directional filters and deletion together", () => {
  const { next, trade } = replaceTrade(original, undefined, [entry, exit]);
  const edited = replaceTrade(next, trade, [
    entry,
    { ...exit, at: partial.at, quantity: "4" },
  ]);
  expect(review(edited.next, end).trades).toHaveLength(0);
  expect(review(edited.next, middle).trades[0].closed).toBeDefined();
  expect(
    daily(edited.next, middle, "INR", "", "abc", "Short").trades,
  ).toHaveLength(0);
  expect(
    daily(edited.next, middle, "INR", "", "abc", "Long").fees.toString(),
  ).toBe("1");
  expect(replaceTrade(edited.next, edited.trade, []).next).toEqual(original);
});
it("prevents over-closing, accidental merging and early exits", () => {
  expect(() =>
    replaceTrade(original, undefined, [entry, { ...exit, quantity: "5" }]),
  ).toThrow();
  const { next } = replaceTrade(original, undefined, [entry]);
  expect(() =>
    replaceTrade(next, undefined, [{ ...entry, id: "other" }]),
  ).toThrow();
  expect(() => validateOrder([exit], [entry])).toThrow();
});
