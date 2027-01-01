import { importedJournal, inCurrency } from "./imported";
import Papa from "papaparse";
import { D, zero, stamp, type Fill, type Currency, positive } from "./records";
import { report } from "./report";
import { groups } from "./trades";
import type { Data } from "./vault";

const headers = [
  "Time",
  "Contract",
  "Side",
  "Filled/Remaining",
  "Exec.Price",
  "Trading Fees",
  "Cashflow",
  "Realised P&L",
  "Net P&L",
  "Order ID",
  "Status",
];
function amount(s: string) {
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) throw Error("Expected a decimal number.");
  return new D(s).toFixed();
}
const moneyColumns = [
  "Exec.Price",
  "Trading Fees",
  "Realised P&L",
  "Net P&L",
  "Cashflow",
  "Stop Price",
];
function monetaryFields(r: Record<string, string>, headerUnit?: Currency) {
  const units = new Set<Currency>();
  if (headerUnit) units.add(headerUnit);
  function identify(label: string) {
    const code = label.toUpperCase();
    if (code === "₹" || code === "INR") units.add("INR");
    else if (code === "$" || code === "USD") units.add("USD");
    else throw Error("Unsupported currency. Use INR or USD.");
  }
  if (r.Currency) identify(r.Currency);
  for (const key of moneyColumns) {
    if (!r[key]) continue;
    let raw = r[key]
      .replace(/^([+-]?)\s*(₹|\$|USD|INR)\s*/i, (_, sign, label) => {
        identify(label);
        return sign;
      })
      .replace(/\s*(₹|\$|USD|INR)$/i, (_, label) => {
        identify(label);
        return "";
      });
    if (
      /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^[+-]?\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/.test(
        raw,
      )
    )
      raw = raw.replaceAll(",", "");
    r[key] = raw.replace(/^\+/, "").trim();
  }
  if (units.size > 1)
    throw Error(
      "Conflicting price and P&L currencies within one order. Use a common currency for this row.",
    );
  return [...units][0];
}
function parseOrder(
  r: Record<string, string>,
  line: number,
  headerUnit?: Currency,
) {
  const unit = monetaryFields(r, headerUnit);
  const order = r["Order ID"],
    contract = r.Contract.toUpperCase(),
    side = r.Side.toLowerCase();
  if (!order || !contract || !r.Status || !(side === "buy" || side === "sell"))
    throw Error("Missing order ID, contract, status or valid side.");
  const match = r.Time.match(
    /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d(?:\.\d{1,9})?)(Z|[+-]\d\d:\d\d)(?:\s+.*)?$/,
  );
  if (!match) throw Error("Expected an order timestamp with UTC offset.");
  const at = match[1] + "T" + match[2] + match[3];
  const instant = stamp(at);
  const parts = r["Filled/Remaining"].split("/");
  if (parts.length !== 2) throw Error("Invalid Filled/Remaining.");
  const quantity = positive(parts[0], true).toFixed(),
    remaining = positive(parts[1], true).toFixed();
  if (quantity === "0") {
    if (
      ["Trading Fees", "Realised P&L", "Net P&L", "Cashflow"].some(
        (k) => r[k] && !new D(amount(r[k])).isZero(),
      )
    )
      throw Error("Unfilled order has financial activity.");
    return { line, order, contract, status: r.Status };
  }
  const price = positive(r["Exec.Price"]).toFixed();
  const charges = positive(r["Trading Fees"], true).toFixed(),
    gross = amount(r["Realised P&L"]),
    net = amount(r["Net P&L"]);
  if (!new D(gross).minus(charges).eq(net))
    throw Error(
      "Net P&L does not reconcile with realized P&L less trading fees.",
    );
  const cashflow = r.Cashflow ? amount(r.Cashflow) : undefined;
  const stop = r["Stop Price"] ? amount(r["Stop Price"]) : undefined;
  return {
    line,
    order,
    contract,
    status: r.Status,
    unit,
    execution: {
      at,
      instant,
      side: side as Fill["side"],
      quantity,
      remaining,
      price,
      charges,
      gross,
      net,
      cashflow,
      stop,
    },
  };
}
type Order = ReturnType<typeof parseOrder>;
export function parseDelta(csv: string) {
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), {
    delimiter: csv.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",",
    skipEmptyLines: "greedy",
  });
  const labels = new Set<Currency>();
  const keys =
    parsed.data.shift()?.map((k) => {
      const clean = k.trim();
      const found = clean.match(/^(.+?)\s*[([](INR|USD|₹|\$)[)\]]$/i);
      if (!found || !moneyColumns.includes(found[1])) return clean;
      labels.add(["INR", "₹"].includes(found[2].toUpperCase()) ? "INR" : "USD");
      return found[1];
    }) ?? [];
  if (labels.size > 1)
    throw Error("Price and P&L headers use conflicting currencies.");

  const missing = headers.filter((k) => !keys.includes(k));
  if (missing.length || new Set(keys).size !== keys.length)
    throw Error(
      missing.length
        ? "Missing columns: " + missing.join(", ")
        : "Duplicate column names.",
    );
  const errors = parsed.errors.map(
    (e) => "CSV row " + ((e.row ?? 0) + 1) + ": " + e.message,
  );
  const orders: Order[] = [];
  parsed.data.forEach((cells, i) => {
    try {
      if (cells.length !== keys.length) throw Error("Unexpected column count.");
      orders.push(
        parseOrder(
          Object.fromEntries(keys.map((k, n) => [k, cells[n].trim()])),
          i + 2,
          [...labels][0],
        ),
      );
    } catch (e) {
      errors.push("Row " + (i + 2) + ": " + (e as Error).message);
    }
  });
  if (!parsed.data.length) errors.push("This report has no orders.");
  const executed = orders.filter((o) => o.execution);
  const unmarked = executed.filter((o) => !o.unit).length;
  const units = [...new Set(executed.flatMap((o) => (o.unit ? [o.unit] : [])))];
  return {
    unmarked,
    units,
    count: parsed.data.length,
    orders,
    errors,
    contracts: [
      ...new Set(orders.filter((o) => o.execution).map((o) => o.contract)),
    ],
  };
}
export type Settings = {
  account: string;
  currency: Currency;
  sizes: Record<string, string>;
  batch: string;
};
export function previewDelta(
  file: ReturnType<typeof parseDelta>,
  data: Data,
  settings: Settings,
) {
  const { account, currency, sizes, batch } = settings;
  const errors = [...file.errors],
    ignored: string[] = [];
  const saved = new Map(data.journal.fills.map((f) => [f.id, f]));
  const ids = new Set(data.importIds);
  const added: Fill[] = [];
  const seen = new Set<string>();
  let gross = zero,
    fees = zero,
    net = zero,
    cashflow = zero;
  for (const o of file.orders) {
    const id = JSON.stringify(["delta", account, o.order]);
    const row = "Row " + o.line + " · " + o.contract + " · " + o.order;
    const x = o.execution;
    const sourceUnit = o.unit ?? currency;
    if (!x) {
      if (saved.has(id) || ids.has(id))
        errors.push(row + " changed to unfilled. Review the original order.");
      ignored.push(row + " · " + o.status + " · zero fills");
      seen.add(id);
      continue;
    }
    const previous = saved.get(id);
    const size = sizes[o.contract];
    try {
      const instrument = {
        id: JSON.stringify(["delta", o.contract]),
        market: "Delta Exchange",
        contract: o.contract,
        unit: "contract" as const,
        currency: sourceUnit,
        pointValue: "1",
        size: positive(size).toFixed(),
        payoff: "linear",
      };
      const f: Fill = {
        id,
        account,
        instrument,
        source: "delta",
        at: x.at,
        side: x.side,
        price: x.price,
        quantity: x.quantity,
        charges: x.charges,
        delta: {
          order: o.order,
          batch,
          gross: x.gross,
          net: x.net,
          cashflow: x.cashflow,
          status: o.status,
          remaining: x.remaining,
          stop: x.stop,
        },
      };
      if (previous) {
        const earlier = inCurrency(previous, "INR"),
          incoming = inCurrency(f, "INR");
        const old = earlier.delta,
          updated = incoming.delta!;
        if (
          !old ||
          previous.instrument.contract !== o.contract ||
          previous.instrument.size !== instrument.size ||
          stamp(previous.at) !== x.instant ||
          previous.side !== x.side ||
          previous.quantity !== x.quantity ||
          earlier.price !== incoming.price ||
          earlier.charges !== incoming.charges ||
          old.status !== o.status ||
          old.gross !== updated.gross ||
          old.net !== updated.net ||
          old.cashflow !== updated.cashflow ||
          old.remaining !== x.remaining ||
          old.stop !== updated.stop
        ) {
          errors.push(
            row + " changed or uses different units. Review before importing.",
          );
        } else ignored.push(row + " · already included");
        continue;
      }
      if (ids.has(id) || seen.has(id))
        throw Error("Conflicting order history.");
      seen.add(id);
      added.push(f);
      saved.set(id, f);
      const display = inCurrency(f, data.currency);
      gross = gross.plus(display.delta!.gross);
      fees = fees.plus(display.charges);
      net = net.plus(display.delta!.net);
      if (display.delta!.cashflow !== undefined)
        cashflow = cashflow.plus(display.delta!.cashflow);
    } catch (e) {
      errors.push(row + " · " + (e as Error).message);
    }
  }
  added.sort((a, b) => stamp(a.at).localeCompare(stamp(b.at)));
  const journal = { ...data.journal, fills: [...data.journal.fills, ...added] };
  const patch = {
    journal,
    importIds: [...data.importIds, ...added.map((f) => f.id)],
  };
  const selected = new Set(added.map((f) => f.id));
  let trades: ReturnType<typeof groups> = [];
  try {
    const analysis = importedJournal(journal);
    const result = report(analysis, { account, currency: data.currency });
    const times = new Set<string>();
    const matches = new Map(result.exits.map((e) => [e.fill.id, e]));
    for (const f of analysis.fills) {
      if (!f.delta || f.account !== account) continue;
      const key = JSON.stringify([f.instrument.id, stamp(f.at)]);
      if (times.has(key))
        throw Error(
          f.instrument.contract +
            " has simultaneous orders. Resolve their sequence before importing.",
        );
      times.add(key);
      const exit = matches.get(f.id);
      const expected = new D(f.delta.gross);
      if (!exit && !expected.isZero())
        throw Error(
          "Order " +
            f.delta.order +
            " has realized P&L without an entry. Include earlier history.",
        );
      if (exit && exit.gross.minus(expected).abs().gt("0.000000000000000001"))
        throw Error(
          "Order " +
            f.delta.order +
            " does not match reported P&L. Check prior history, price units and contract size.",
        );
    }
    trades = groups(analysis, result).filter((t) =>
      t.fills.some((f) => selected.has(f.id)),
    );
  } catch (e) {
    errors.push((e as Error).message);
  }
  return {
    patch,
    errors,

    ignored,
    added,
    trades,
    gross,
    fees,
    net,
    cashflow,
  };
}
export function lastBatch(data: Data) {
  const batch = [...data.journal.fills].reverse().find((f) => f.delta)
    ?.delta?.batch;
  return batch
    ? data.journal.fills.filter((f) => f.delta?.batch === batch)
    : [];
}
export function undoDelta(data: Data) {
  const ids = new Set(lastBatch(data).map((f) => f.id));
  const journal = {
    ...data.journal,
    fills: data.journal.fills.filter((f) => !ids.has(f.id)),
  };
  report(importedJournal(journal));
  return { journal, importIds: data.importIds.filter((id) => !ids.has(id)) };
}
