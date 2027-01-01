import { useMemo, useRef, useState } from "react";
import { parseDelta, previewDelta, lastBatch, undoDelta } from "./delta";
import type { Controls } from "./JournalGate";
import { D, convert, type Currency } from "./records";
import { dayOf, local } from "./trades";

export function DeltaImport({
  data,
  save,
  open,
}: {
  data: Controls["data"];
  save: Controls["save"];
  open: (date: string, account: string, mode: "Monthly" | "Daily") => void;
}) {
  const [file, setFile] = useState<ReturnType<typeof parseDelta>>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [account, setAccount] = useState(data.journal.accounts[0].id);
  const [currency, setCurrency] = useState<Currency | "">("");
  const [paste, setPaste] = useState("");
  const [pasting, setPasting] = useState(false);
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [undo, setUndo] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [review, setReview] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const previous = lastBatch(data);
  const latest = previous.at(-1);
  const preview = useMemo(
    () =>
      file && (!file.unmarked || currency)
        ? previewDelta(file, data, {
            account,
            currency: currency || "INR",
            sizes,
            batch,
          })
        : undefined,
    [file, data, account, currency, sizes, batch],
  );
  function reset() {
    setConfirm(false);
    setReview(false);
    setUndo(false);
    setMessage("");
    setError("");
  }
  async function load(source: Blob) {
    reset();
    setBusy(true);
    setFile(undefined);
    setCurrency("");
    try {
      if (source.size > 16 * 1024 * 1024)
        throw Error("Choose a CSV smaller than 16 MB.");
      const parsed = parseDelta(await source.text());
      setBatch(crypto.randomUUID());
      setSizes(
        Object.fromEntries(
          parsed.contracts.map((c) => [
            c,
            ["BTCUSD", "XAUTUSD"].includes(c) ? "0.001" : "",
          ]),
        ),
      );
      setFile(parsed);
      setPaste("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function apply(remove: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (
        !remove &&
        (!preview ||
          preview.errors.length ||
          !preview.added.length ||
          !confirm ||
          !review)
      )
        return;
      const patch = remove ? undoDelta(data) : preview!.patch;
      if (!(await save(patch))) {
        setError("No changes saved. Check the storage message above.");
        return;
      }
      reset();
      setFile(undefined);
      if (picker.current) picker.current.value = "";
      setMessage(
        remove
          ? "Last import undone."
          : "Saved " +
              preview!.added.length +
              " filled orders in your encrypted journal.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="delta">
      <h2>Delta Exchange · Order History</h2>
      <div className="delta-body">
        <p>
          Upload a monthly CSV or paste the header and rows from a spreadsheet.
          Each fill is assigned to its local trading day. Only confirmed orders
          are saved. Order summaries use the reported time and average execution
          price. Individual fill times may differ.
        </p>
        <div className="actions">
          <button
            disabled={busy}
            aria-pressed={!pasting}
            onClick={() => {
              reset();
              setFile(undefined);
              setPasting(false);
            }}
          >
            Upload file
          </button>
          <button
            disabled={busy}
            aria-pressed={pasting}
            onClick={() => {
              reset();
              setFile(undefined);
              setPasting(true);
            }}
          >
            Paste data
          </button>
        </div>
        {pasting && (
          <>
            <label>
              Order history
              <textarea
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
                value={paste}
                placeholder="Paste CSV or tab-separated rows with headers"
                onChange={(e) => {
                  reset();
                  setFile(undefined);
                  setPaste(e.target.value);
                }}
              />
            </label>
            <button
              disabled={busy || !paste.trim()}
              onClick={() => void load(new Blob([paste]))}
            >
              Preview pasted data
            </button>
          </>
        )}
        <fieldset disabled={busy}>
          {!pasting && (
            <label>
              Order History CSV
              <input
                ref={picker}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void load(f);
                }}
              />
            </label>
          )}
          <label>
            Journal account
            <select
              aria-label="Journal account"
              value={account}
              onChange={(e) => {
                reset();
                setAccount(e.target.value);
              }}
            >
              {data.journal.accounts.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          {file && (
            <>
              {file.unmarked > 0 && (
                <label>
                  Currency for {file.unmarked} unlabeled orders
                  <select
                    aria-label="CSV currency"
                    value={currency}
                    onChange={(e) => {
                      reset();
                      setCurrency(e.target.value as Currency);
                    }}
                  >
                    <option value="">Choose INR or USD</option>
                    <option>INR</option>
                    <option>USD</option>
                  </select>
                </label>
              )}
              {file.contracts.map((c) => (
                <label key={c}>
                  {c} units per contract
                  <input
                    inputMode="decimal"
                    placeholder="Enter size"
                    value={sizes[c] ?? ""}
                    onChange={(e) => {
                      reset();
                      setSizes({ ...sizes, [c]: e.target.value });
                    }}
                  />
                </label>
              ))}
            </>
          )}
        </fieldset>
        {file && (
          <p>
            {file.units.length > 0 &&
              "Detected " + file.units.join(" and ") + ". "}
            {file.unmarked > 0 &&
              "Choose the source currency for unmarked rows. The contract name does not determine currency. "}
            Reporting in {data.currency} at ₹85 per USD.
          </p>
        )}
        {file &&
          !preview &&
          file.errors.map((e, i) => (
            <p role="alert" key={i}>
              {e}
            </p>
          ))}
        {busy && <p role="status">Working…</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {file && preview && (
          <>
            <h3>Import preview · {data.currency}</h3>
            <p>
              {file.count} orders · {preview.ignored.length} ignored ·{" "}
              {preview.added.length} new fills ·{" "}
              {preview.trades.filter((t) => t.closed).length} closed trades ·{" "}
              {preview.trades.filter((t) => !t.closed).length} open
            </p>
            <div className="day-summary panel">
              <div>
                Realized <b>{preview.gross.toFixed(2)}</b>
              </div>
              <div>
                Fees <b>{preview.fees.toFixed(2)}</b>
              </div>
              <div>
                Net P&L <b>{preview.net.toFixed(2)}</b>
              </div>
            </div>
            <p>
              New orders only. Net includes fees. The stop trigger is retained
              separately from the initial SL.
            </p>
            {preview.errors.length > 0 && (
              <div role="alert">
                <b>Resolve {preview.errors.length} issues before saving</b>
                {preview.errors.map((e, i) => (
                  <p key={i}>{e}</p>
                ))}
              </div>
            )}
            {preview.ignored.length > 0 && (
              <details>
                <summary>Ignored rows ({preview.ignored.length})</summary>
                {preview.ignored.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </details>
            )}
            {preview.trades.length > 0 && (
              <div className="delta-scroll">
                <table>
                  <caption>
                    Positions including prior fills · {data.currency}
                  </caption>
                  <thead>
                    <tr>
                      {[
                        "Contract",
                        "Direction",
                        "Entry",
                        "Last exit",
                        "Remaining",
                        "Position net",
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.trades.map((t) => {
                      const exit = t.exits.at(-1);
                      return (
                        <tr key={t.position.id}>
                          <td>{t.position.instrument.contract}</td>
                          <td>{t.direction}</td>
                          <td>
                            {local(t.entries[0].at).replace("T", " ")}
                            <small>
                              Avg{" "}
                              {convert(
                                t.position.average,
                                "INR",
                                data.currency,
                              ).toFixed(4)}
                            </small>
                          </td>
                          <td>
                            {exit ? local(exit.fill.at).replace("T", " ") : "—"}
                            <small>
                              {exit &&
                                convert(
                                  new D(exit.fill.price),
                                  "INR",
                                  data.currency,
                                ).toFixed(4)}
                            </small>
                          </td>
                          <td>{t.position.quantity.abs().toFixed()}</td>
                          <td>
                            {t.closed
                              ? convert(
                                  t.position.net,
                                  "INR",
                                  data.currency,
                                ).toFixed(2)
                              : "Open"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!!preview.added.length && (
              <details>
                <summary>Order details ({preview.added.length})</summary>
                {preview.added.map((f) => (
                  <p key={f.id}>
                    {f.delta?.order} · {f.at} · {f.instrument.contract} ·{" "}
                    {f.instrument.currency} · {f.side} {f.quantity} @ {f.price}{" "}
                    · Fees {f.charges} · Net {f.delta?.net}
                  </p>
                ))}
              </details>
            )}
            {!preview.errors.length && preview.added.length > 0 && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => setConfirm(e.target.checked)}
                  />
                  I confirm the contract sizes and source currencies for
                  execution prices, fees and P&L.
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={review}
                    onChange={(e) => setReview(e.target.checked)}
                  />
                  I reviewed the proposed trades and possible duplicates. Each
                  contract started flat or continues its saved Delta position.
                </label>
                <button
                  className="primary"
                  disabled={busy || !review || !confirm}
                  onClick={() => void apply(false)}
                >
                  Import {preview.added.length} filled orders
                </button>
              </>
            )}
          </>
        )}
        {latest && (
          <>
            <h3>Last saved import</h3>
            <p>
              {latest.account} · {previous.length} orders · {dayOf(previous[0])}{" "}
              to {dayOf(latest)}
            </p>
            <div className="actions">
              <button
                disabled={busy}
                onClick={() => open(dayOf(latest), latest.account, "Daily")}
              >
                Review last day
              </button>
              <button
                disabled={busy}
                onClick={() => open(dayOf(latest), latest.account, "Monthly")}
              >
                Review month
              </button>
              <button disabled={busy} onClick={() => setUndo(!undo)}>
                {undo ? "Cancel undo" : "Undo last import"}
              </button>
            </div>
            {undo && (
              <>
                <p>
                  This removes all {previous.length} orders from the last import
                  and recalculates positions. Other entries stay in the journal.
                </p>
                <button
                  disabled={busy}
                  className="danger"
                  onClick={() => void apply(true)}
                >
                  Confirm undo
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
