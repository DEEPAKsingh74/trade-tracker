import { it, expect } from "vitest";
import Papa from "papaparse";
import { monthlyCsv, monthlyReport } from "./month";
import { daily, timestamp } from "./trades";
import { statistics } from "./report";
import { zero, type Fill, type Journal } from "./records";

const all = { symbol: "", direction: "", tag: null, account: "" };
function f(
  id: string,
  date: string,
  price: number,
  side: Fill["side"],
  symbol = "A",
  extra: Partial<Fill> = {},
): Fill {
  return {
    id,
    at: timestamp(date + "T11:00:00"),
    price: String(price),
    side,
    account: "Main",
    quantity: "1",
    charges: "0",
    source: "manual",
    instrument: {
      market: "Test",
      unit: "unit",
      id: symbol,
      contract: symbol,
      currency: "INR",
      payoff: "linear",
      pointValue: "1",
      size: "1",
    },
    ...extra,
  };
}
const first = "2024-02-01",
  second = "2024-02-02",
  third = "2024-02-03",
  last = "2024-02-29";
const journal: Journal = {
  accounts: [{ id: "Main", name: "Main" }],
  capital: [
    {
      id: "deposit",
      account: "Main",
      kind: "deposit",
      currency: "INR",
      amount: "1000",
      at: timestamp(first + "T08:00:00"),
    },
  ],
  fills: [
    f("01", "2024-01-31", 100, "buy", "A", {
      quantity: "2",
      sl: "95",
      charges: "2",
      tags: ["Swing", "Trend"],
    }),
    f("02", first, 111, "sell"),
    f("03", second, 95, "sell"),
    f("04", second, 100, "sell", "B", { sl: "110", tags: ["Trend"] }),
    f("05", second, 110, "buy", "B", { charges: "1" }),
    f("06", second, 100, "buy", "C"),
    f("07", second, 100, "sell", "C"),
    f("08", third, 100, "buy", "D"),
    f("09", third, 100, "sell", "D"),
    f("10", last, 50, "buy", "E", { charges: "1" }),
  ],
};
it("separates exit-day gains from lifetime outcomes and weights win rate by trade count", () => {
  const m = monthlyReport(journal, first, "INR", all);
  expect(m.calendar.length).toBe(29);
  expect(m.stats.realized.toNumber()).toBe(-7);
  expect(m.stats.closed).toBe(4);
  expect(m.stats.winRate.text).toBe("25.00%");
  expect(m.stats.averageWin.text).toBe("4.00");
  expect(m.stats.largestLoss.text).toBe("11.00");
  expect(m.stats.totalR.text).toBe("-0.70");
  expect(m.stats.averageR.text).toBe("-0.35");
  expect(m.stats.drawdown.toNumber()).toBe(17);
  expect(m.stats.fees.toNumber()).toBe(2);
  expect([m.profitable, m.losing, m.flat]).toEqual([1, 1, 1]);
  expect(m.best.day).toBe(first);
  expect(m.worst?.day).toBe(second);
  expect(m.calendar[2].summary.exits).toBe(1);
  expect(m.calendar[3].active).toBe(false);
  expect(m.calendar[28].active).toBe(true);
  expect(m.calendar[28].summary.exits).toBe(0);
  expect(m.calendar[28].running.toNumber()).toBe(-7);
});
it("reconciles calendar, daily journal and breakdowns with multiple tags", () => {
  const m = monthlyReport(journal, first, "INR", all);
  for (const d of m.calendar) {
    const review = daily(journal, d.day, "INR", "", "", "");
    expect(
      statistics(review.exits, "INR").realized.eq(d.summary.realized),
    ).toBe(true);
    expect(review.fees.eq(d.summary.fees)).toBe(true);
  }
  for (const rows of [m.comparisons.symbol, m.comparisons.direction]) {
    expect(
      rows
        .reduce((s, r) => s.plus(r.summary.realized), zero)
        .eq(m.stats.realized),
    ).toBe(true);
  }
  expect(
    m.comparisons.tag.find((r) => r.name === "Trend")?.summary.closed,
  ).toBe(2);
  const filtered = monthlyReport(journal, first, "INR", {
    ...all,
    direction: "Short",
    tag: "Trend",
    symbol: "B",
  });
  expect(filtered.rows.length).toBe(2);
  expect(filtered.stats.realized.toNumber()).toBe(-11);
  expect(filtered.result.capital.balance.eq(m.result.capital.balance)).toBe(
    true,
  );
  expect(
    daily(journal, second, "INR", "", "B", "Short", "Trend").trades,
  ).toHaveLength(1);
});
it("limits current activity and capital to today and handles empty periods", () => {
  const m = monthlyReport(journal, first, "INR", all, first);
  expect(m.current).toBe(true);
  expect(m.stats.closed).toBe(0);
  expect(m.stats.realized.toNumber()).toBe(10);
  expect(m.result.capital.opening.toNumber()).toBe(-2);
  expect(m.result.capital.balance.toNumber()).toBe(1009);
  const blank = monthlyReport(journal, "2023-01-01", "INR", all);
  expect(blank.best).toBeUndefined();
  expect(blank.stats.averageWin.text).toBe("—");
  expect(blank.stats.winRate.text).toBe("—");
});
it("protects exported spreadsheet cells and preserves negative numeric results", () => {
  const j = {
    ...journal,
    fills: journal.fills.map((row) => ({
      ...row,
      instrument: { ...row.instrument, market: ' =1+2,"test"' },
      tags: ["@risk"],
    })),
  };
  const csv = monthlyCsv(monthlyReport(j, first, "INR", all));
  const rows = Papa.parse<Record<string, string>>(csv, { header: true }).data;
  expect(rows[0].Market).toBe(`' =1+2,"test"`);
  expect(rows[0].Tags).toBe("'@risk");
  expect(rows[1]["Realized net"]).toBe("-6.00");
});
