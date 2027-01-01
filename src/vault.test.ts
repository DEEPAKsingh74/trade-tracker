import { afterEach, expect, it, vi } from "vitest";
import {
  commit,
  create,
  empty,
  read,
  sameJournal,
  seal,
  summary,
  unlock,
} from "./vault";
import { report } from "./report";

const phrase = "fictional violet harbor compass";
const fixture = create(phrase);
afterEach(() => vi.unstubAllGlobals());

it("persists authenticated ciphertext only and generates new nonces", async () => {
  const first = await fixture;
  const second = await seal(first, first.data);
  expect(first.key.extractable).toBe(false);
  expect(first.raw).not.toContain(phrase);
  expect(Object.keys(JSON.parse(first.raw))).toEqual([
    "version",
    "salt",
    "iv",
    "ciphertext",
  ]);
  expect(JSON.parse(second.raw).iv).not.toBe(JSON.parse(first.raw).iv);
  await expect(create("short")).rejects.toThrow(/12/);
});
it("round trips settings, notes, imported IDs, open positions and reports", async () => {
  const data = empty();
  data.currency = "USD";
  data.importIds = ["fictional-order-001"];
  data.journal.capital.push({
    id: "deposit",
    account: "Main",
    at: "2026-12-01T10:00:00Z",
    kind: "deposit",
    amount: "8500",
    currency: "INR",
    note: "fictional confidential note",
  });
  const instrument = {
    id: "test",
    contract: "TEST",
    market: "sample",
    unit: "unit" as const,
    pointValue: "1",
    size: "1",
    currency: "USD",
    payoff: "linear",
  };
  const entry = {
    id: "buy",
    account: "Main",
    at: "2026-12-02T10:00:00Z",
    source: "delta" as const,
    side: "buy" as const,
    quantity: "2",
    price: "20",
    charges: "0.1",
    instrument,
    tags: ["example"],
    sl: "15",
  };
  data.journal.fills.push(entry, {
    ...entry,
    id: "sell",
    at: "2026-12-03T10:00:00Z",
    side: "sell",
    quantity: "1",
    price: "25",
  });
  const { raw } = await seal(await fixture, data);
  expect(raw).not.toContain("fictional");
  const restored = await unlock(raw, phrase);
  expect(restored.data).toEqual(data);
  expect(summary(restored.data).open).toBe(1);
  const results = (d: typeof data) =>
    report(d.journal, { currency: d.currency });
  expect(results(restored.data)).toEqual(results(data));
});
it("rejects unknown versions, damaged files and incorrect passphrases", async () => {
  const { raw } = await fixture;
  await expect(unlock(raw, "wrong")).rejects.toThrow(/Incorrect/);
  const body = JSON.parse(raw);
  body.ciphertext =
    (body.ciphertext[0] === "A" ? "B" : "A") + body.ciphertext.slice(1);
  await expect(unlock(JSON.stringify(body), phrase)).rejects.toThrow(/damaged/);
  await expect(unlock('{"version":2}', phrase)).rejects.toThrow(/version/);
  await expect(unlock("bad", phrase)).rejects.toThrow(/Invalid/);
});
it("rejects invalid account references, unknown settings and repeated import IDs", async () => {
  const first = await fixture;
  const data = empty();
  await expect(seal(first, { ...data, importIds: ["x", "x"] })).rejects.toThrow(
    /Duplicate/,
  );
  await expect(seal(first, { ...data, usdInr: 90 as 85 })).rejects.toThrow(
    /Invalid/,
  );
  data.journal.capital.push({
    id: "id",
    at: "2026-04-01T10:00:00Z",
    account: "missing",
    amount: "1",
    currency: "INR",
    kind: "opening",
  });
  await expect(seal(first, data)).rejects.toThrow(/Invalid/);
});
it("does not replace a newer copy or remove the old copy on a failed write", async () => {
  vi.stubGlobal("navigator", {
    locks: { request: async (_: string, f: () => void) => f() },
  });
  const setItem = vi.fn(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  vi.stubGlobal("localStorage", { getItem: () => "previous", setItem });
  await expect(commit("outdated", "new")).rejects.toThrow(/another tab/);
  expect(setItem).not.toHaveBeenCalled();
  await expect(commit("previous", "new")).rejects.toThrow(/full/);
  expect(read()).toBe("previous");
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw Error();
    },
  });
  expect(() => read()).toThrow(/blocked/);
});

it("compares journal contents independently of export metadata", async () => {
  const a = await fixture;
  const b = await seal(a, {
    ...a.data,
    lastExport: new Date().toISOString(),
    changed: true,
  });
  expect(sameJournal(a.data, b.data)).toBe(true);
  expect(sameJournal(a.data, { ...b.data, currency: "USD" })).toBe(false);
  expect(sameJournal(a.data, { ...b.data, importIds: ["another"] })).toBe(
    false,
  );
  b.data.journal.accounts[0].name = "Updated";
  expect(sameJournal(a.data, b.data)).toBe(false);
});
it("retains the backup passphrase when replacing a different journal", async () => {
  const backup = await create("separate fictional passphrase");
  const restored = await seal(backup, backup.data);
  expect(restored.raw).not.toBe(backup.raw);
  await expect(unlock(restored.raw, phrase)).rejects.toThrow(/Incorrect/);
  expect(
    (await unlock(restored.raw, "separate fictional passphrase")).data,
  ).toEqual(backup.data);
});

// Fictional encrypted fixture generated with the original Step 4 vault, before Delta metadata.
import legacy from "../checks/legacy-v1.txt?raw";
it("opens a pre-Delta v1 backup and preserves records on the next save", async () => {
  const old = await unlock(legacy, "fictional prior version");
  expect(old.data.currency).toBe("USD");
  expect(old.data.journal.fills[0].note).toBe("fictional v1 record");
  expect(summary(old.data).open).toBe(0);
  expect(old.data.journal.fills).toHaveLength(1);
  const saved = await seal(old, old.data);
  expect((await unlock(saved.raw, "fictional prior version")).data).toEqual(
    old.data,
  );
});
