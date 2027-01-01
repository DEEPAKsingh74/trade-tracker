import { Download, Printer } from "lucide-react";
import { days, display, today } from "./dates";
import { convert, D, zero } from "./records";
import { monthlyCsv, type Month } from "./month";
import type Decimal from "decimal.js";

const titles = {
  symbol: "Symbol",
  direction: "Direction",
};
type Dimension = keyof typeof titles;
function signed(n: Decimal) {
  const value = n.toDecimalPlaces(2);
  return (value.gt(0) ? "+" : "") + value.toFixed(2);
}
function download(m: Month) {
  if (
    !window.confirm(
      "This CSV contains unencrypted account and trade details. Anyone with the file can read them. Save it somewhere private. Continue?",
    )
  )
    return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\uFEFF", monthlyCsv(m)], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "trade-report-" + m.period + "-" + m.currency + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function Curve({ m }: { m: Month }) {
  const points = [
    zero,
    ...m.calendar
      .filter((d) => !d.future)
      .map((d) => d.running.toDecimalPlaces(2)),
  ];
  const high = D.max(...points),
    low = D.min(...points);
  const y = (v: Decimal) =>
    high.eq(low)
      ? 95
      : 20 + high.minus(v).div(high.minus(low)).toNumber() * 150;
  const x = (i: number) => 108 + (650 * i) / m.calendar.length;
  const path = points.map((v, i) => x(i) + "," + y(v)).join(" ");
  return (
    <section className="panel curve">
      <h2>Cumulative realized P&L · {m.currency}</h2>
      {m.stats.exits ? (
        <svg
          viewBox="0 0 786 215"
          role="img"
          aria-label={
            "Cumulative realized net by day, ending at " +
            signed(m.stats.realized)
          }
        >
          {Array.from(new Set([high, low, zero].map((v) => v.toFixed(2)))).map(
            (label) => {
              const v = new D(label);
              return (
                <g key={label}>
                  <line
                    x1={108}
                    y1={y(v)}
                    x2={758}
                    y2={y(v)}
                    stroke={v.isZero() ? "#97a6b9" : "#e4eaf1"}
                  />
                  <text x={98} y={y(v) + 5} textAnchor="end">
                    {label}
                  </text>
                </g>
              );
            },
          )}
          <polygon
            points={
              x(0) +
              "," +
              y(zero) +
              " " +
              path +
              " " +
              x(points.length - 1) +
              "," +
              y(zero)
            }
            fill="#295ce611"
          />
          <polyline
            points={path}
            fill="none"
            stroke="#295ce6"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {m.calendar.map((d, i) => (
            <g key={d.day}>
              {d.summary.exits > 0 && (
                <circle cx={x(i + 1)} cy={y(d.running)} r="4" fill="#295ce6">
                  <title>{d.day + " · " + signed(d.running)}</title>
                </circle>
              )}
              {(i % 7 === 0 || (i === m.calendar.length - 1 && i % 7 > 2)) && (
                <text x={x(i + 1)} y={202} textAnchor="middle">
                  {i + 1}
                </text>
              )}
            </g>
          ))}
        </svg>
      ) : (
        <p>No exits in this period.</p>
      )}
    </section>
  );
}
function Metrics({
  heading,
  items,
}: {
  heading: string;
  items: [string, string | number | Month["stats"]["averageR"]][];
}) {
  return (
    <section className="panel">
      <h2>{heading}</h2>
      <dl>
        {items.map(([name, item]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd title={typeof item === "object" ? item.reason : undefined}>
              {typeof item === "object" ? item.text : item}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
type Props = {
  m: Month;
  open: (day: string) => void;
  drill: (key: Dimension, name: string) => void;
};
export function Monthly({ m, open, drill }: Props) {
  const s = m.stats;
  const dayText = (item: Month["worst"]) =>
    item
      ? display(item.day, { day: "numeric", month: "short" }) +
        " · " +
        signed(item.net)
      : "—";
  return (
    <div className="month-report">
      <div className="month-title">
        <b>
          {display(m.period + "-01", { month: "long", year: "numeric" })}{" "}
          {m.current && "· Month to date"} · {m.currency}
        </b>
        <div className="actions">
          <button onClick={() => window.print()}>
            <Printer />
            Print
          </button>
          <button disabled={!m.rows.length} onClick={() => download(m)}>
            <Download />
            Export CSV
          </button>
        </div>
        <p>
          {m.filters.account || "All accounts"} ·{" "}
          {m.filters.symbol || "All symbols"} ·{" "}
          {m.filters.direction || "Both directions"}{" "}
        </p>
      </div>
      <section className="panel">
        <h2>Trading calendar</h2>
        <div className="calendar">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {days(m.period + "-01", true).map((day, index) => {
            if (!day) return <span key={index} />;
            const d = m.calendar[Number(day.slice(-2)) - 1];
            const value = d.summary.exits
              ? signed(d.net)
              : d.active
                ? "Entry"
                : "—";
            const style = d.net.gt(0)
              ? "positive"
              : d.net.lt(0)
                ? "negative"
                : d.summary.exits
                  ? "flat"
                  : "";
            return (
              <button
                key={day}
                className={style}
                aria-current={day === today() ? "date" : undefined}
                onClick={() => open(day)}
                aria-label={
                  display(day, { dateStyle: "full" }) +
                  " · " +
                  value +
                  " · " +
                  d.summary.closed +
                  " closed"
                }
              >
                <b>{Number(day.slice(-2))}</b>
                <span>{value}</span>
                <small>{d.active ? d.summary.closed + " closed" : ""}</small>
              </button>
            );
          })}
        </div>
        <p>
          Daily net includes partial exits. Entry means no exits. A dash
          indicates no fills.
        </p>
      </section>
      <Curve m={m} />
      <div className="month-grid">
        <Metrics
          heading="Closed positions"
          items={[
            ["Breakevens", s.flat],
            ["Loss rate", s.lossRate],
            ["Total gains", s.gains.toFixed(2)],
            ["Total losses", s.losses.toFixed(2)],
            ["Average win", s.averageWin],
            ["Average loss", s.averageLoss],
            ["Largest win", s.largestWin],
            ["Largest loss", s.largestLoss],
            ["Expectancy", s.expectancy],
            ["Profit factor", s.profitFactor],
            ["Average R", s.averageR],
            ["Total R", s.totalR],
            ["Known initial risk", s.covered + " / " + s.closed],
          ]}
        />
        <Metrics
          heading="Activity and streaks"
          items={[
            ["Fees charged", s.fees.toFixed(2)],
            ["Max drawdown", s.drawdown.toFixed(2)],
            ["Win streak", s.longestWin],
            ["Loss streak", s.longestLoss],
            ["Profitable days", m.profitable],
            ["Losing days", m.losing],
            ["Flat exit days", m.flat],
            ["Best day", dayText(m.best)],
            ["Worst day", dayText(m.worst)],
          ]}
        />
      </div>
      <p>
        Closed results use lifetime net on final close. Loss amounts are
        positive magnitudes. Drawdown uses each exit in order. R excludes trades
        without a known initial risk.
      </p>
      <section className="panel comparisons">
        <h2>Trade breakdown</h2>
        <p>Select a symbol or direction to review its fills.</p>
        {(Object.keys(titles) as Dimension[]).map((key) => (
          <div className="table-wrap" key={key}>
            <table>
              <thead>
                <tr>
                  <th>{titles[key]}</th>
                  <th>Closed</th>
                  <th>Win rate</th>
                  <th>Fees</th>
                  <th>Net P&L</th>
                  <th>Avg R</th>
                </tr>
              </thead>
              <tbody>
                {m.comparisons[key].map(({ name, summary: r }) => (
                  <tr key={name}>
                    <td>
                      <button onClick={() => drill(key, name)}>
                        {name || "Untagged"}
                      </button>
                    </td>
                    <td>{r.closed}</td>
                    <td>{r.winRate.text}</td>
                    <td>{r.fees.toFixed(2)}</td>
                    <td>{r.exits ? signed(r.realized) : "—"}</td>
                    <td>{r.averageR.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {!m.rows.length && <p>No matching activity.</p>}
      </section>
      {!!m.rows.length && (
        <section className="panel">
          <h2>Matching fills · {m.rows.length}</h2>
          <div className="table-wrap activity">
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Symbol</th>
                  <th>Direction</th>
                  <th>Fill</th>
                  <th>Quantity</th>
                  <th>Fees</th>
                  <th>Net P&L</th>
                </tr>
              </thead>
              <tbody>
                {m.rows.map((r) => (
                  <tr key={r.trade.position.id + "-" + r.fill.id}>
                    <td>
                      <button onClick={() => open(r.date)}>{r.date}</button>
                    </td>
                    <td>{r.fill.instrument.contract}</td>
                    <td>{r.trade.direction}</td>
                    <td>{r.exit ? "Exit" : "Entry"}</td>
                    <td>{r.quantity.toFixed()}</td>
                    <td>{r.fees.toFixed(2)}</td>
                    <td>
                      {r.exit
                        ? signed(
                            convert(
                              r.exit.net,
                              r.fill.instrument.currency,
                              m.currency,
                            ),
                          )
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
