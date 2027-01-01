import { days, today } from "./dates";
import {
  D,
  convert,
  stamp,
  zero,
  type Journal,
  type Fill,
  type Currency,
} from "./records";
import {
  groups,
  dayOf,
  matchesTrade,
  strategyTags,
  type Trade,
} from "./trades";
import { report, statistics } from "./report";
import type { Exit } from "./positions";
import type Decimal from "decimal.js";

type Activity = {
  trade: Trade;
  fill: Fill;
  date: string;
  quantity: Decimal;
  fees: Decimal;
  exit?: Exit;
};
export type Filters = {
  symbol: string;
  direction: string;
  tag: string | null;
  account: string;
};
function summarize(rows: Activity[], currency: Currency) {
  const exits = rows.flatMap((row) => (row.exit ? [row.exit] : []));
  return {
    ...statistics(exits, currency),
    fees: rows.reduce((s, r) => s.plus(r.fees), zero),
    exits: exits.length,
  };
}
function partition(rows: Activity[], key: (row: Activity) => string[]) {
  const buckets = new Map<string, Activity[]>();
  for (const row of rows)
    for (const k of key(row)) {
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k)!.push(row);
    }
  return buckets;
}
export function monthlyReport(
  j: Journal,
  date: string,
  currency: Currency,
  filters: Filters,
  now = today(),
) {
  const period = date.slice(0, 7),
    current = period === now.slice(0, 7);
  const source = current
    ? {
        ...j,
        fills: j.fills.filter((f) => dayOf(f) <= now),
        capital: j.capital.filter((c) => today(new Date(c.at)) <= now),
      }
    : j;
  const result = report(source, { period, currency, account: filters.account });
  const rows: Activity[] = [];
  for (const trade of groups(source, result)) {
    if (!matchesTrade(trade, filters.symbol, filters.direction, filters.tag))
      continue;
    trade.entries.forEach((fill, i) => {
      const date = dayOf(fill);
      if (!date.startsWith(period)) return;
      const { quantity, fees } = trade.position.entries[i];
      rows.push({
        trade,
        fill,
        date,
        quantity,
        fees: convert(fees, fill.instrument.currency, currency),
      });
    });
    for (const exit of trade.exits) {
      const fill = exit.fill;
      rows.push({
        trade,
        fill,
        date: dayOf(fill),
        exit,
        quantity: exit.quantity,
        fees: convert(exit.exitFees, fill.instrument.currency, currency),
      });
    }
  }
  rows.sort((a, b) => {
    const t = stamp(a.fill.at).localeCompare(stamp(b.fill.at));
    return (
      t ||
      (a.fill.id === b.fill.id
        ? Number(!!b.exit) - Number(!!a.exit)
        : a.fill.id < b.fill.id
          ? -1
          : 1)
    );
  });
  const byDay = partition(rows, (r) => [r.date]);
  let running = zero;
  const calendar = days(period + "-01", true)
    .filter(Boolean)
    .map((day) => {
      const items = byDay.get(day) ?? [];
      const summary = summarize(items, currency);
      running = running.plus(summary.realized);
      return {
        day,
        active: items.length > 0,
        future: current && day > now,
        summary,
        running,
        net: summary.realized.toDecimalPlaces(2),
      };
    });
  const ranked = calendar
    .filter((d) => d.summary.exits)
    .sort((a, b) => b.net.cmp(a.net));
  function compare(keys: (r: Activity) => string[]) {
    return Array.from(partition(rows, keys), ([name, items]) => ({
      name,
      summary: summarize(items, currency),
    })).sort((a, b) => b.summary.realized.cmp(a.summary.realized));
  }
  return {
    period,
    current,
    filters,
    currency,
    result,
    rows,
    calendar,
    stats: summarize(rows, currency),
    profitable: ranked.filter((d) => d.net.gt(0)).length,
    losing: ranked.filter((d) => d.net.lt(0)).length,
    flat: ranked.filter((d) => d.net.isZero()).length,
    best: ranked[0],
    worst: ranked.at(-1),
    comparisons: {
      symbol: compare((r) => [r.fill.instrument.contract.toUpperCase()]),
      direction: compare((r) => [r.trade.direction]),
      tag: compare((r) =>
        strategyTags(r.trade).filter(
          (tag) => filters.tag === null || filters.tag === tag,
        ),
      ),
    },
  };
}
export type Month = ReturnType<typeof monthlyReport>;

// Always quote text, and neutralize spreadsheet formulas even after leading whitespace.
function cell(value: string) {
  const text = /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋－＠]|^[\t\r\n]/u.test(value)
    ? "'" + value
    : value;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function monthlyCsv(m: Month) {
  const header = [
    "Local date",
    "Timestamp",
    "Account",
    "Market",
    "Symbol",
    "Direction",
    "Tags",
    "Action",
    "Quantity",
    "Price",
    "Price currency",
    "Reporting currency",
    "Fees",
    "Realized net",
    "Closed position net",
    "R",
  ];
  return [
    header.join(","),
    ...m.rows.map(({ date, trade, fill, exit, quantity, fees }) => {
      const fx = (v: Decimal) =>
        convert(v, fill.instrument.currency, m.currency).toFixed(2);
      return [
        ...[
          date,
          fill.at,
          fill.account,
          fill.instrument.market,
          fill.instrument.contract,
          trade.direction,
          strategyTags(trade).join(", "),
          exit ? "Exit" : "Entry",
        ].map(cell),
        quantity.toFixed(),
        convert(new D(fill.price), fill.instrument.currency, m.currency)
          .toDecimalPlaces(12)
          .toFixed(),
        m.currency,
        m.currency,
        fees.toFixed(),
        exit ? fx(exit.net) : "",
        exit?.closed ? fx(exit.closed.net) : "",
        exit?.closed?.rMultiple?.toFixed(2) ?? "",
      ].join(",");
    }),
  ].join("\r\n");
}
