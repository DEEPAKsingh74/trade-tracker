import { it, expect } from "vitest";
import { parseDelta, previewDelta, undoDelta, lastBatch } from "./delta";
import { empty, create, unlock, seal } from "./vault";
import { report } from "./report";

const header =
  "Time,Contract,Qty,Side,Filled/Remaining,Exec.Price,Trading Fees,Cashflow,Realised P&L,Net P&L,Order ID,Status,Stop Price,Explanation";
const buy =
  '2026-01-30 12:00:00.123456+05:30 IST Asia/Kolkata,BTCUSD,99,buy,4/1,100,2,99,0,-2,1234567890123456789,cancelled,90,"quote, test"';
const partial =
  "2026-01-31 12:00:00+05:30,BTCUSD,2,sell,2/0,110,1,20,20,19,2,closed,,";
const close =
  "2026-02-02 12:00:00+05:30,BTCUSD,2,sell,2/0,95,1,-10,-10,-11,3,closed,,";
const zero = "2026-02-03 12:00:00+05:30,BTCUSD,2,buy,0/2,,0,,,0,4,closed,,";
const settings = {
  account: "Main",
  batch: "one",
  currency: "INR" as const,
  sizes: { BTCUSD: "1" },
};
const file = (...rows: string[]) => parseDelta([header, ...rows].join("\r\n"));
it("uses executions including partial cancellations, with quoted CSV and reverse order", () => {
  const p = previewDelta(
    file(close, zero, partial, buy, buy),
    empty(),
    settings,
  );
  expect(p.errors).toEqual([]);
  expect(p.ignored).toHaveLength(2);
  expect(p.added.map((f) => f.quantity)).toEqual(["4", "2", "2"]);
  expect(p.added[0].at).toBe("2026-01-30T12:00:00.123456+05:30");
  expect(p.added[0].sl).toBeUndefined();
  expect(p.added[0].delta?.stop).toBe("90");
  expect(p.trades[0].position.entries[0].plan.source).toBe("assumed");
  expect(p.trades[0].closed?.rMultiple).toBeNull();
  expect(p.net.toNumber()).toBe(6);
  expect(p.cashflow.toNumber()).toBe(109);
  const jan = report(p.patch.journal, { period: "2026-01" }),
    feb = report(p.patch.journal, { period: "2026-02" });
  expect(jan.stats.closed).toBe(0);
  expect(jan.stats.realized.toNumber()).toBe(18);
  expect(feb.stats.realized.toNumber()).toBe(-12);
  expect(feb.stats.closed).toBe(1);
  expect(feb.stats.wins).toBe(1);
  expect(feb.capital.balance.toNumber()).toBe(6);
});
it("reuses saved positions and deduplicates per account across encrypted reload and undo", async () => {
  const data = empty();
  data.journal.accounts.push({ id: "B", name: "B" });
  const first = previewDelta(file(buy), data, settings);
  const original = { ...data, ...first.patch };
  const second = previewDelta(file(buy, partial, close), original, {
    ...settings,
    batch: "two",
  });
  expect(second.errors).toEqual([]);
  expect(second.added).toHaveLength(2);
  const pass = "fictional test passphrase";
  const saved = await seal(await create(pass), { ...data, ...second.patch });
  const restored = (await unlock(saved.raw, pass)).data;
  expect(
    previewDelta(file(buy, partial, close), restored, settings).added,
  ).toHaveLength(0);
  expect(
    previewDelta(file(buy), restored, { ...settings, account: "B" }).added,
  ).toHaveLength(1);
  expect(lastBatch(restored)).toHaveLength(2);
  const undone = undoDelta(restored);
  expect(undone).toEqual(first.patch);
  expect(report(undone.journal).positions[0].quantity.toNumber()).toBe(4);
});
it("rejects incomplete history, timestamp collisions, malformed data and changed orders", () => {
  expect(() => parseDelta("Order ID\n123")).toThrow();
  for (const rows of [
    [partial],
    [buy, partial.replace("01-31 12:00:00", "01-30 12:00:00.123456")],
    [buy, buy.replace("100", "103")],
    [buy.replace("4/1", "bad")],
    [buy.replace("0,-2", "0,-3")],
    [buy, partial.replace("110", "105")],
    ["short,row"],
  ]) {
    expect(
      previewDelta(file(...rows), empty(), settings).errors.length,
    ).toBeGreaterThan(0);
  }
});
it("handles reversals without duplicating trading fees", () => {
  const p = previewDelta(
    file(buy, partial.replace("2/0", "6/0").replace("20,19", "40,39")),
    empty(),
    settings,
  );
  expect(p.errors).toEqual([]);
  expect(p.trades).toHaveLength(2);
  const r = report(p.patch.journal);
  expect(r.positions[0].quantity.toNumber()).toBe(-2);
  const reverseEntry = r.positions[0].entries[0];
  expect(reverseEntry.quantity.toNumber()).toBe(2);
  expect(reverseEntry.fees.plus(r.exits[0].exitFees).toString()).toBe("1");
  expect(r.capital.balance.toNumber()).toBe(37);
});
it("excludes legacy manual trades from analysis and preserves their notes", () => {
  const data = empty();
  const f = previewDelta(file(buy), data, settings).added[0];
  data.journal.fills.push({
    ...f,
    source: "manual",
    id: "manual",
    instrument: { ...f.instrument, id: "manual-symbol" },
    delta: undefined,
    note: "Keep this",
  });
  const p = previewDelta(file(buy), data, settings);
  expect(p.trades).toHaveLength(1);
  expect(undoDelta({ ...data, ...p.patch }).journal).toEqual(data.journal);
});

import {importedJournal} from "./imported"
import {daily} from "./trades"
import {monthlyReport} from "./month"
it("matches USD entries to INR exits across months, including repeated exports",()=>{
 const jan=file(buy.replace("100,2,99","$100,$2,99"))
 expect(jan.units).toEqual(["USD"])
 expect(jan.unmarked).toBe(0)
 const initial=previewDelta(jan,empty(),settings)
 expect(initial.errors).toEqual([])
 expect(initial.added[0].price).toBe("100")
 expect(initial.net.toString()).toBe("-170")
 const again=buy.replace('100,2,99,0,-2','"₹8,500",170,8415,0,-170').replace('cancelled,90','cancelled,7650')
 const exit=close.replace('2/0,95,1,-10,-10,-11','4/0,₹8075,85,-1700,-1700,-1785')
 const data={...empty(),...initial.patch}
 const imported=previewDelta(file(again,exit),data,{...settings,batch:"two"})
 expect(imported.errors).toEqual([])
 expect(imported.added).toHaveLength(1)
 expect(imported.ignored).toHaveLength(1)
 const records=importedJournal(imported.patch.journal)
 const m=monthlyReport(records,"2026-02-01","USD",{account:"",symbol:"",tag:null,direction:""})
 expect(m.stats.realized.toString()).toBe("-23")
 expect(m.stats.lossCount).toBe(1)
 const day=daily(records,"2026-02-02","INR","","","")
 expect(day.exits[0].net.toString()).toBe("-1955")
 expect(day.fees.toString()).toBe("85")
 expect(imported.patch.journal.fills[0].instrument.currency).toBe("USD")
})
it("accepts pasted spreadsheet rows, plain orders and currency headers",()=>{
 const raw=[header.replace("Net P&L","Net P&L (USD)"),partial].join("\n").replaceAll(",","\t")
 expect(parseDelta(raw).units).toEqual(["USD"])
 expect(file(buy).unmarked).toBe(1)
 expect(file(buy.replace("100,2,99","$100,₹2,99")).errors).toHaveLength(1)
 expect(parseDelta([header+",Currency",partial+",USD"].join("\n")).units).toEqual(["USD"])
})
it("keeps legacy capital and manual activity out of imported results",()=>{
 const old=empty()
 old.journal.capital.push({id:"fund",account:"Main",kind:"deposit",currency:"INR",amount:"999",at:"2025-01-01T00:00:00Z"})
 const p=previewDelta(file(buy,partial,close),old,settings)
 const active=importedJournal(p.patch.journal)
 expect(active.capital).toEqual([])
 expect(p.patch.journal.capital).toEqual(old.journal.capital)
 expect(report(active).stats.wins).toBe(1)
})
