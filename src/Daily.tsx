import { ChartCandlestick } from "lucide-react";
import type Decimal from "decimal.js";
import { D, convert, type Currency } from "./records";
import { dayOf, local, type daily } from "./trades";
import { inCurrency } from "./imported";

type Props = {
  day: ReturnType<typeof daily>;
  date: string;
  currency: Currency;
  filtered: boolean;
  clear: () => void;
};
export function Daily({ day, date, currency, filtered, clear }: Props) {
  return (
    <section className="panel history">
      <h2>Trade history</h2>
      {!day.trades.length && (
        <div className="empty">
          <div className="chart">
            <ChartCandlestick size={42} />
          </div>
          <h3>{filtered ? "No matching trades" : "No trades for this day"}</h3>
          {filtered ? (
            <button onClick={clear}>Clear filters</button>
          ) : (
            <a href="#Import">Upload or paste Delta order history</a>
          )}
        </div>
      )}
      {day.trades.map((t) => {
        const { position: p, closed } = t,
          i = p.instrument;
        const money = (value: Decimal) => convert(value, i.currency, currency);
        const net = money(p.net).toDecimalPlaces(2);
        const status = closed
          ? net.gt(0)
            ? "Win"
            : net.lt(0)
              ? "Loss"
              : "Breakeven"
          : "Open at day-end";
        const carried = dayOf(t.entries[0]) < date;
        const activity = t.fills.filter((f) => dayOf(f) === date);
        return (
          <article key={p.id}>
            <div className="trade-head">
              <div>
                <b>
                  {i.contract} · {t.direction}
                </b>
                <small>
                  {p.account} · {i.market} {carried && " · Carried in"}
                </small>
              </div>
              <div>
                <b className={net.gt(0) ? "profit" : net.lt(0) ? "loss" : ""}>
                  {status}
                </b>
                <small>
                  {closed
                    ? "Lifetime net " + net.toFixed(2) + " " + currency
                    : p.quantity.abs().toString() + " " + i.unit + " remaining"}
                </small>
              </div>
            </div>
            {activity.map((f) => {
              const exit = t.exits.find((e) => e.fill.id === f.id);
              return (
                <p key={f.id}>
                  {local(f.at).slice(11)} · {exit ? "Exit" : "Entry"} ·{" "}
                  {exit?.quantity.toString() ??
                    p.entries
                      .find((e) => e.fillId === f.id)
                      ?.quantity.toFixed()}{" "}
                  @{" "}
                  {new D(inCurrency(f, currency).price)
                    .toDecimalPlaces(12)
                    .toFixed()}{" "}
                  {currency}{" "}
                  {exit &&
                    " · Net " +
                      convert(exit.net, i.currency, currency).toFixed(2) +
                      " " +
                      currency}
                </p>
              );
            })}
            <details>
              <summary>Trade details</summary>
              <p>
                {i.unit} size {i.size} · Point value {i.pointValue} · Amounts in{" "}
                {currency}
              </p>
              <p>
                Average entry {money(p.average).toDecimalPlaces(8).toFixed()} ·
                Initial risk {p.risk ? money(p.risk).toFixed(2) : "—"} ·
                Realized net {net.toFixed(2)} {currency} · R{" "}
                {closed?.rMultiple?.toFixed(2) ?? "—"}
              </p>
              {t.fills.map((source) => {
                const f = inCurrency(source, currency);
                const exit = t.exits.find((e) => e.fill.id === f.id),
                  entry = p.entries.find((e) => e.fillId === f.id),
                  plan = entry?.plan;
                return (
                  <div className="fill" key={f.id}>
                    <b>
                      {exit ? "Exit" : "Entry"} ·{" "}
                      {local(f.at).replace("T", " ")}
                    </b>
                    <p>
                      {f.source} · {f.side}{" "}
                      {(exit?.quantity ?? entry?.quantity)?.toFixed()} @{" "}
                      {new D(f.price).toDecimalPlaces(12).toFixed()} · Fees{" "}
                      {money(exit?.exitFees ?? entry!.fees)
                        .toDecimalPlaces(8)
                        .toFixed()}
                    </p>
                    {f.delta && (
                      <p>
                        Order {f.delta.order} · {f.delta.status} · Remaining{" "}
                        {f.delta.remaining} · Order net {f.delta.net} · Cashflow{" "}
                        {f.delta.cashflow ?? "—"} · Stop price{" "}
                        {f.delta.stop ?? "—"}
                      </p>
                    )}
                    {plan && (
                      <p>
                        SL {f.sl ?? "—"} · TP {f.tp ?? "—"} · Risk to reward{" "}
                        {plan.rewardPerRisk
                          ? "1:" + plan.rewardPerRisk.toFixed(2)
                          : "—"}{" "}
                        ({plan.source})
                      </p>
                    )}
                    {exit && (
                      <p>
                        Gross {money(exit.gross).toFixed(2)} · Matched fees{" "}
                        {money(exit.entryFees.plus(exit.exitFees))
                          .toDecimalPlaces(8)
                          .toFixed()}{" "}
                        · Net {money(exit.net).toFixed(2)}
                      </p>
                    )}
                    {f.tags?.length ? <p>Tags · {f.tags.join(", ")}</p> : null}
                    {f.note && <p>Notes · {f.note}</p>}
                  </div>
                );
              })}
            </details>
          </article>
        );
      })}
    </section>
  );
}
