import { it, expect } from "vitest";
import { report } from "./report";
import {
  convert,
  D,
  type Capital,
  type Fill,
  type Instrument,
  type Journal,
} from "./records";
const instrument: Instrument = {
  id: "X",
  market: "test",
  contract: "X",
  unit: "unit",
  currency: "INR",
  size: "1",
  pointValue: "1",
  payoff: "linear",
};
function event(n: number) {
  return {
    id: "e" + n,
    account: "A",
    at: new Date(2026, 0, 30 + n, 12).toISOString(),
  };
}
function fill(
  n: number,
  side: Fill["side"],
  price: number,
  extra: Partial<Fill> = {},
): Fill {
  return {
    ...event(n),
    source: "manual",
    side,
    price: String(price),
    quantity: "2",
    charges: "0",
    instrument,
    ...extra,
  };
}
function cash(
  n: number,
  amount: string,
  kind: Capital["kind"] = "deposit",
): Capital {
  return { ...event(n), kind, amount, currency: "INR" };
}
function journal(fills: Fill[] = [], capital: Capital[] = []): Journal {
  return {
    accounts: ["A", "B"].map((id) => ({ id, name: id })),
    fills,
    capital,
  };
}
it("meets the long, short and breakeven examples", () => {
  const r = report(
    journal([
      fill(1, "buy", 100, { sl: "95", charges: "2" }),
      fill(2, "sell", 110),
      fill(3, "sell", 100, { sl: "105" }),
      fill(4, "buy", 105),
      fill(5, "buy", 100),
      fill(6, "sell", 100),
    ]),
  );
  expect(r.exits.map((e) => e.net.toString())).toEqual(["18", "-10", "0"]);
  expect(r.stats.realized.toNumber()).toBe(8);
  expect(r.stats.winRate.text).toBe("33.33%");
  expect(r.stats.profitFactor.text).toBe("1.80");
  expect(r.stats.totalR.text).toBe("0.80");
  expect(r.stats.coverage.text).toBe("66.67%");
  expect(r.stats.expectancy.text).toBe("2.67");
  expect(r.stats.drawdown.toNumber()).toBe(10);
});
it("books fees on fill dates and realizes partial profits across months", () => {
  const j = journal(
    [
      fill(0, "buy", 100, { charges: "2" }),
      fill(1, "sell", 110, { quantity: "1" }),
      fill(3, "sell", 95, { quantity: "1" }),
    ],
    [cash(-1, "1000", "opening"), cash(2, "400")],
  );
  const jan = report(j, { period: "2026-01" }),
    feb = report(j, { period: "2026-02" });
  expect(jan.stats.closed).toBe(0);
  expect(jan.stats.realized.toNumber()).toBe(9);
  expect(jan.capital.balance.toNumber()).toBe(1008);
  expect(feb.capital.opening.toNumber()).toBe(1008);
  expect(feb.capital.balance.toNumber()).toBe(1403);
  expect(feb.stats.realized.toNumber()).toBe(-6);
  expect(feb.stats.drawdown.toNumber()).toBe(6);
  expect(feb.stats.expectancy.text).toBe("3.00");
  expect(feb.stats.wins).toBe(1);
});
it("supports scaling and reversals with a proportional fee split", () => {
  const r = report(
    journal([
      fill(1, "buy", 100),
      fill(2, "buy", 110),
      fill(3, "sell", 115, { quantity: "6", charges: "6" }),
      fill(4, "buy", 110),
    ]),
  );
  expect(r.exits.map((e) => e.net.toNumber())).toEqual([36, 8]);
  expect(r.capital.balance.toNumber()).toBe(44);
});
it("preserves the fee remainder for the final exit", () => {
  const r = report(
    journal([
      fill(1, "buy", 100, { quantity: "3", charges: "1" }),
      ...[2, 3, 4].map((n) => fill(n, "sell", 100, { quantity: "1" })),
    ]),
  );
  expect(r.exits[2].closed?.net.toString()).toBe("-1");
});
it("uses fixed conversion, fractional lots and marks only when supplied", () => {
  const j = journal([
    fill(0, "sell", 100, {
      quantity: "0.5",
      instrument: {
        ...instrument,
        unit: "lot",
        currency: "USD",
        size: "10",
        pointValue: "2",
      },
    }),
  ]);
  expect(report(j).positions[0].unrealized).toBeNull();
  const p = report(j, { marks: new Map([["e0", "98"]]) }).positions[0];
  expect(p.unrealized?.toNumber()).toBe(1700);
  expect(p.entries[0].plan.source).toBe("assumed");
  expect(p.entries[0].plan.rewardPerRisk?.toNumber()).toBe(3);
  expect(p.risk).toBeNull();
  expect(
    convert(convert(new D(10), "USD", "INR"), "INR", "USD").toNumber(),
  ).toBe(10);
});
it("compounds across a deposit and recomputes after edits", () => {
  const j = journal(
    [
      fill(1, "buy", 100),
      fill(2, "sell", 600),
      fill(4, "buy", 100),
      fill(5, "sell", 900),
    ],
    [cash(0, "10000", "opening"), cash(3, "5000")],
  );
  const r = report(j);
  expect(r.capital.balance.toNumber()).toBe(17600);
  expect(r.capital.booked.toNumber()).toBe(2600);
  expect(r.capital.returns.text).toBe("21.00%");
  j.capital[1].at = event(6).at;
  expect(report(j).capital.returns.text).toBe("26.00%");
});
it("cancels internal transfers across accounts and excludes flows from returns", () => {
  const j = journal(
    [],
    [
      cash(0, "1000"),
      { ...cash(1, "250", "transfer"), destination: "B" },
      cash(2, "50", "withdrawal"),
    ],
  );
  expect(report(j).capital.balance.toNumber()).toBe(950);
  expect(report(j, { account: "A" }).capital.balance.toNumber()).toBe(700);
  expect(report(j, { account: "B" }).capital.balance.toNumber()).toBe(250);
  expect(report(j).capital.returns.text).toBe("0.00%");
  expect(report(j).stats.winRate.text).toBe("—");
});
it("keeps incomplete plans explicit and excludes unknown risks", () => {
  const r = report(
    journal([fill(1, "buy", 100, { tp: "120" }), fill(2, "sell", 80)]),
  );
  expect(r.exits[0].closed?.entries[0].plan.source).toBe("missing SL");
  expect(r.stats.averageR.value).toBeNull();
  expect(r.capital.returns.value).toBeNull();
});
it("rejects incomplete or invalid inputs", () => {
  for (const extra of [
    { sl: "110" },
    { quantity: "0" },
    { price: "NaN" },
    { instrument: { ...instrument, payoff: "inverse" } },
    { instrument: { ...instrument, currency: "EUR" } },
  ])
    expect(() => report(journal([fill(1, "buy", 100, extra)]))).toThrow();
});
it("breaks winning streaks on flat trades and orders equal times by ID", () => {
  const fills = [101, 100, 101].flatMap((price, i) => [
    fill(i * 2, "buy", 100),
    fill(i * 2 + 1, "sell", price),
  ]);
  for (const f of fills) f.at = event(1).at;
  expect(report(journal(fills.reverse())).stats.longestWin).toBe(1);
});
it("allocates the exact cost when an average price repeats", () => {
  const r = report(
    journal([
      fill(0, "buy", 1),
      fill(1, "buy", 2, { quantity: "1" }),
      fill(2, "sell", 2, { quantity: "1" }),
      fill(3, "sell", 1),
    ]),
  );
  expect(r.capital.balance.isZero()).toBe(true);
  expect(r.stats.flat).toBe(1);
});
it("distinguishes contracts and accounts and counts fees at half-cent precision", () => {
  const r = report(
    journal([
      fill(0, "buy", 10, { sl: "9", tp: "13" }),
      fill(1, "sell", 10, { account: "B" }),
      fill(2, "sell", 10, {
        instrument: { ...instrument, id: "Y", contract: "Y" },
      }),
      fill(3, "sell", 10, { charges: "0.005" }),
    ]),
  );
  expect(r.positions).toHaveLength(2);
  expect(r.stats.losses.toString()).toBe("0.01");
  expect(r.exits[0].closed?.rMultiple?.toString()).toBe("-0.0025");
});
it("preserves same-day deposits, withdrawal dates and balances in a month with no trades", () => {
  const r = report(
    journal(
      [],
      [
        cash(0, "100", "opening"),
        cash(2, "10"),
        { ...cash(2, "20"), id: "extra" },
        cash(3, "5", "withdrawal"),
      ],
    ),
    { period: "2026-02" },
  );
  expect(r.capital.opening.toString()).toBe("100");
  expect(r.capital.deposits.toString()).toBe("30");
  expect(r.capital.balance.toString()).toBe("125");
  expect(r.capital.returns.text).toBe("0.00%");
  expect(r.stats.closed).toBe(0);
});

it("keeps returns undefined when a later deposit follows an unfunded fee-free fill", () => {
  const r = report(
    journal([fill(0, "buy", 100), fill(2, "sell", 110)], [cash(1, "1000")]),
  );
  expect(r.capital.returns.value).toBeNull();
  expect(r.capital.balance.toString()).toBe("1020");
});
it("rounds lifetime USD outcomes after conversion and keeps unrounded ledger totals", () => {
  const j = journal([
    fill(0, "buy", 100),
    fill(1, "sell", 100, { price: "100.2125" }),
    fill(2, "buy", 100),
    fill(3, "sell", 100, { charges: "0.425" }),
    fill(4, "buy", 100),
    fill(5, "sell", 100, { price: "100.17" }),
  ]);
  const { stats, capital } = report(j, { currency: "USD" });
  expect([stats.wins, stats.lossCount, stats.flat]).toEqual([1, 1, 1]);
  expect(stats.profitFactor.text).toBe("1.00");
  expect(stats.expectancy.text).toBe("0.00");
  expect(stats.realized.toString()).toBe("0.004");
  expect(capital.balance.toString()).toBe("0.004");
  expect(j.fills[1].price).toBe("100.2125");
});
it("orders fractional timestamps across offsets and assigns the device-local date", () => {
  const first = {
    ...cash(0, "100", "opening"),
    at: "2026-02-01T05:30:00.000001+05:30",
    id: "z",
  };
  const second = {
    ...cash(0, "5"),
    at: "2026-02-01T00:00:00.000002Z",
    id: "a",
  };
  const date = new Date("2026-02-01T00:00:00Z");
  const period = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  const r = report(journal([], [second, first]), { period });
  expect(r.ledger.map((row) => row.id)).toEqual(["z", "a"]);
  expect(r.capital.contributions.toNumber()).toBe(105);
  expect(() =>
    report(journal([], [cash(0, "1"), cash(1, "2", "opening")])),
  ).toThrow(/Opening balance/);
});
it("ignores open marks for returns and offsets both legs of a portfolio transfer", () => {
  const j = journal(
    [fill(1, "buy", 100)],
    [cash(0, "1000"), { ...cash(2, "250", "transfer"), destination: "B" }],
  );
  const r = report(j, { marks: new Map([["e1", "120"]]) });
  expect(r.positions[0].unrealized?.toString()).toBe("40");
  expect(r.capital.returns.text).toBe("0.00%");
  expect(r.capital.transfers.isZero()).toBe(true);
  expect(report(j, { account: "B" }).capital.transfers.toNumber()).toBe(250);
  expect(report(j, { account: "A" }).capital.transfers.toNumber()).toBe(-250);
});
it("refuses unrecognized sides, capital events and reporting currencies at runtime", () => {
  expect(() =>
    report(journal([fill(0, "unknown" as Fill["side"], 1)])),
  ).toThrow();
  expect(() =>
    report(journal([], [cash(0, "10", "unknown" as Capital["kind"])])),
  ).toThrow();
  expect(() =>
    report(journal([], [cash(0, "10")]), { currency: "EUR" as "USD" }),
  ).toThrow();
});

it("converts at exactly 85 INR per USD", () => {
  const inr = convert(new D(10), "USD", "INR");
  expect(inr.toString()).toBe("850");
  expect(convert(inr, "INR", "USD").toString()).toBe("10");
});
it.each([
  [undefined, undefined, "assumed", "3", null],
  ["95", "120", "provided", "4", "2"],
  ["95", undefined, "missing TP", null, "2"],
  [undefined, "120", "missing SL", null, null],
] as const)(
  "keeps the price and risk evidence separate for SL %s and TP %s",
  (sl, tp, source, reward, r) => {
    const closed = report(
      journal([fill(1, "buy", 100, { sl, tp }), fill(2, "sell", 110)]),
    ).exits[0].closed!;
    const plan = closed.entries[0].plan;
    expect(plan.source).toBe(source);
    expect(plan.sl?.toString()).toBe(sl);
    expect(plan.tp?.toString()).toBe(tp);
    expect(plan.rewardPerRisk?.toString() ?? null).toBe(reward);
    expect(closed.rMultiple?.toString() ?? null).toBe(r);
  },
);
it("counts a fractional gross gain as a loss when charges exceed it", () => {
  const r = report(
    journal([
      fill(1, "buy", 10.125, { charges: "0.20" }),
      fill(2, "sell", 10.25, { charges: "0.10" }),
    ]),
  );
  expect(r.exits[0].gross.toString()).toBe("0.25");
  expect(r.stats.lossCount).toBe(1);
  expect(r.stats.realized.toString()).toBe("-0.05");
  expect(r.stats.drawdown.toString()).toBe("0.05");
});
it.each([true, false])("handles consecutive outcomes with wins=%s", (wins) => {
  const s = report(
    journal([
      fill(1, "buy", 100),
      fill(2, "sell", wins ? 110 : 90),
      fill(3, "sell", 100),
      fill(4, "buy", wins ? 95 : 105),
    ]),
  ).stats;
  expect(s.winRate.text).toBe(wins ? "100.00%" : "0.00%");
  expect(s.profitFactor.text).toBe(wins ? "—" : "0.00");
  expect(s.longestLoss).toBe(wins ? 0 : 2);
  expect(s.longestWin).toBe(wins ? 2 : 0);
  expect(s.drawdown.toNumber()).toBe(wins ? 0 : 30);
});
it("keeps a midnight year-end close out of the entry month", () => {
  const j = journal([
    fill(0, "buy", 10, {
      at: new Date(2026, 11, 31, 23, 59, 59).toISOString(),
    }),
    fill(1, "sell", 12, { at: new Date(2027, 0, 1, 0, 0).toISOString() }),
  ]);
  const before = report(j, { period: "2026-12" });
  expect(before.positions).toHaveLength(1);
  expect(before.stats.winRate.value).toBeNull();
  expect(before.stats.closed).toBe(0);
  expect(report(j, { period: "2027-01-01" }).stats.realized.toString()).toBe(
    "4",
  );
});
