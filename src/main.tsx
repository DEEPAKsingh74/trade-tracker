import { useEffect, useState, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  ChartCandlestick,
  BookOpen,
  CalendarDays,
  Upload,
  Settings,
  ChevronLeft,
  ChevronRight,
  Clock3,
  SlidersHorizontal,
  TrendingUp,
  Target,
  Layers,
  ArrowDownUp,
  X,
  LockKeyhole,
} from "lucide-react";
import { days, display, move, today, zone } from "./dates";
import { importedJournal } from "./imported";
import { DeltaImport } from "./DeltaImport";
import { Monthly } from "./Monthly";
import { monthlyReport } from "./month";
import { Daily } from "./Daily";

import { daily, dayOf } from "./trades";
import { statistics } from "./report";
import { JournalGate, type Controls } from "./JournalGate";
import type { Currency } from "./records";
import "./style.css";

const tabs = [
  ["Daily", BookOpen],
  ["Monthly", CalendarDays],

  ["Import", Upload],
  ["Settings", Settings],
] as const;
function route() {
  return tabs.find(([name]) => location.hash === "#" + name)?.[0] ?? "Daily";
}
const metrics = [
  ["Net P&L", TrendingUp],
  ["Closed trades", Layers],
  ["Win rate", Target],
  ["Wins / Losses", ArrowDownUp],
] as const;
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function App({ data, save, lock, backup, notice }: Controls) {
  const [view, setView] = useState(route);
  const records = useMemo(() => importedJournal(data.journal), [data.journal]);
  const currency = data.currency;
  const [date, setDate] = useState(
    () => records.fills.map(dayOf).sort().at(-1) ?? today(),
  );
  const [symbol, setSymbol] = useState("");

  const [direction, filterDirection] = useState("");
  const tag = null;
  const monthly = view === "Monthly";

  const [account, select] = useState("");
  const month = monthly
    ? monthlyReport(records, date, currency, {
        account,
        direction,
        symbol,
        tag,
      })
    : undefined;
  const day =
    view === "Daily"
      ? daily(records, date, currency, account, symbol, direction, tag)
      : undefined;
  const stats = day
    ? statistics(day.exits, currency)
    : (month?.stats ?? statistics([], currency));
  const journal = monthly || view === "Daily";
  useEffect(() => {
    function change() {
      setView(route());
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  function openDay(day: string) {
    setDate(day);
    location.hash = "Daily";
    window.scrollTo(0, 0);
  }
  const label = display(
    date,
    monthly
      ? { month: "long", year: "numeric" }
      : { day: "numeric", month: "short", year: "numeric" },
  );
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("content")?.focus();
        }}
      >
        Skip to content
      </a>
      <aside>
        <div className="brand">
          <span>
            <ChartCandlestick size={23} />
          </span>
          Trade Tracker
        </div>
        <nav aria-label="Main">
          {tabs.map(([name, Icon]) => (
            <a
              key={name}
              href={"#" + name}
              aria-current={view === name ? "page" : undefined}
            >
              <Icon size={19} />
              {name}
            </a>
          ))}
        </nav>
      </aside>
      <main id="content" tabIndex={-1}>
        <header>
          <div>
            <h1>
              {monthly
                ? "Monthly report"
                : view === "Daily"
                  ? "Daily journal"
                  : view}
            </h1>
            <small>
              <Clock3 size={14} />
              {zone} <span>·</span>{" "}
              <select
                aria-label="Reporting currency"
                value={currency}
                onChange={(e) =>
                  void save({ currency: e.target.value as Currency })
                }
              >
                <option>INR</option>
                <option>USD</option>
              </select>
            </small>
          </div>
          <div className="actions">
            <button
              aria-label="Lock journal"
              title="Lock journal"
              onClick={lock}
            >
              <LockKeyhole size={17} /> <span>Lock</span>
            </button>
            {view !== "Import" && (
              <button
                className="primary"
                onClick={() => (location.hash = "Import")}
              >
                <Upload size={18} />
                Import CSV
              </button>
            )}
          </div>
        </header>
        {notice}
        {journal ? (
          <>
            <div className="toolbar">
              <div className="period">
                <button
                  aria-label="Previous period"
                  onClick={() => setDate(move(date, -1, monthly))}
                >
                  <ChevronLeft />
                </button>
                <label>
                  <CalendarDays size={17} />
                  {label}
                  <input
                    aria-label={monthly ? "Choose month" : "Choose date"}
                    type={monthly ? "month" : "date"}
                    pattern={monthly ? "[0-9]{4}-(0[1-9]|1[0-2])" : undefined}
                    min={monthly ? "0001-01" : "0001-01-01"}
                    max={monthly ? "9999-12" : "9999-12-31"}
                    value={monthly ? date.slice(0, 7) : date}
                    onChange={(e) => {
                      if (e.target.value && e.target.validity.valid)
                        setDate(e.target.value + (monthly ? "-01" : ""));
                    }}
                  />
                </label>
                <button
                  aria-label="Next period"
                  onClick={() => setDate(move(date, 1, monthly))}
                >
                  <ChevronRight />
                </button>
              </div>
              <button onClick={() => setDate(today())}>
                {monthly ? "This month" : "Today"}
              </button>
              <select
                aria-label="Account filter"
                value={account}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">All accounts</option>
                {records.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Direction filter"
                value={direction}
                onChange={(e) => filterDirection(e.target.value)}
              >
                <option value="">Both directions</option>
                <option>Long</option>
                <option>Short</option>
              </select>
              <label className="filter">
                <SlidersHorizontal size={16} />
                <input
                  aria-label="Symbol filter"
                  placeholder="All symbols"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                />
                {symbol && (
                  <button
                    aria-label="Clear symbol"
                    onClick={() => setSymbol("")}
                  >
                    <X />
                  </button>
                )}
              </label>
              {monthly && (account || direction || symbol) && (
                <button
                  onClick={() => {
                    filterDirection("");
                    select("");
                    setSymbol("");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            {!monthly && (
              <div className="week panel">
                {days(date, false).map((day, i) => (
                  <button
                    key={day}
                    aria-label={display(day, { dateStyle: "full" })}
                    aria-pressed={day === date}
                    onClick={() => setDate(day)}
                  >
                    {weekdays[i]}
                    <b>{Number(day.slice(-2))}</b>
                  </button>
                ))}
              </div>
            )}
            <div className="metrics">
              {metrics.map(([name, Icon], i) => (
                <section key={name} className="panel">
                  <small>
                    <Icon size={17} />
                    {name}
                  </small>
                  <strong title={i === 2 ? stats.winRate.reason : undefined}>
                    {
                      [
                        (month?.stats.exits ?? day?.exits.length ?? 0)
                          ? stats.realized.toFixed(2)
                          : "—",
                        stats.closed,
                        stats.winRate.text,
                        stats.wins + " / " + stats.lossCount,
                      ][i]
                    }
                  </strong>
                  {i === 2 && stats.winRate.reason && (
                    <small>{stats.winRate.reason}</small>
                  )}
                </section>
              ))}
            </div>
            {day && (
              <section className="panel day-summary">
                <div>
                  Breakeven <b>{stats.flat}</b>
                </div>
                <div>
                  Closed gains{" "}
                  <b className="profit">{stats.gains.toFixed(2)}</b>
                </div>
                <div>
                  Closed losses{" "}
                  <b className="loss">{stats.losses.toFixed(2)}</b>
                </div>
                <div>
                  Fees today <b>{day.fees.toFixed(2)}</b>
                </div>
                <small>
                  Daily net includes partial exits. Closed gains and losses use
                  lifetime trade results.
                </small>
              </section>
            )}
            {month ? (
              <Monthly
                m={month}
                open={openDay}
                drill={(key, name) => {
                  if (key === "symbol") setSymbol(name);
                  if (key === "direction") filterDirection(name);

                  requestAnimationFrame(() =>
                    document
                      .querySelector(".month-report .activity")
                      ?.scrollIntoView({ block: "center" }),
                  );
                }}
              />
            ) : (
              day && (
                <Daily
                  day={day}
                  date={date}
                  currency={currency}

                  filtered={!!(symbol || direction || account)}
                  clear={() => {
                    setSymbol("");
                    filterDirection("");

                    select("");
                  }}
                />
              )
            )}
          </>
        ) : (
          <section className="panel">
            {view === "Settings" ? (
              <>
                <h2>Journal preferences</h2>
                <dl>
                  <dt>Time zone</dt>
                  <dd>{zone}</dd>
                  <dt>Reporting currency</dt>
                  <dd>{currency}</dd>
                  <dt>Fixed conversion</dt>
                  <dd>1 USD = ₹85</dd>
                  <dt>Missing SL and TP</dt>
                  <dd>Assume 1:3 risk to reward</dd>
                  <dt>Storage</dt>
                  <dd>Encrypted on this browser</dd>
                </dl>
                {backup}
              </>
            ) : (
              <DeltaImport
                data={data}
                save={async (patch) => {
                  const saved = await save(patch);
                  if (saved && patch.journal) {
                    setDate(
                      importedJournal(patch.journal)
                        .fills.map(dayOf)
                        .sort()
                        .at(-1) ?? today(),
                    );
                    setSymbol("");
                    filterDirection("");
                    select("");
                  }
                  return saved;
                }}
                open={(day, id, mode) => {
                  select(id);
                  filterDirection("");

                  setSymbol("");
                  if (mode === "Monthly") {
                    setDate(day);
                    location.hash = "Monthly";
                    window.scrollTo(0, 0);
                  } else openDay(day);
                }}
              />
            )}
          </section>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <JournalGate>{(controls) => <App {...controls} />}</JournalGate>,
);
