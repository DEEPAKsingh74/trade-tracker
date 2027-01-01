import { useState, useRef, useEffect, type ReactNode } from "react";
import { ChartCandlestick, LockKeyhole, Download } from "lucide-react";
import { move, today } from "./dates";
import {
  commit,
  create,
  read,
  seal,
  storageKey,
  summary,
  sameJournal,
  unlock,
  VaultError,
  type Data,
  type Session,
} from "./vault";

function download(raw: string) {
  const link = document.createElement("a");
  link.download = "trade-tracker-" + today() + "-" + Date.now() + ".journal";
  link.href = URL.createObjectURL(
    new Blob([raw], { type: "application/octet-stream" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function initial() {
  try {
    return read();
  } catch {
    return undefined;
  }
}
const idle = 15 * 60 * 1000;
export type Controls = {
  data: Data;
  save: (
    patch: Partial<Pick<Data, "journal" | "currency" | "importIds">>,
  ) => Promise<boolean>;
  lock: () => void;
  backup: ReactNode;
  notice: ReactNode;
};

export function JournalGate({
  children,
}: {
  children: (controls: Controls) => ReactNode;
}) {
  // Unmount the entire decrypted tree on lock, including drafts and restore previews.
  const [epoch, reset] = useState(0);
  return (
    <Workspace key={epoch} reset={() => reset((n) => n + 1)}>
      {children}
    </Workspace>
  );
}

function Workspace({
  children,
  reset,
}: {
  children: (controls: Controls) => ReactNode;
  reset: () => void;
}) {
  const [expected, setExpected] = useState(initial);
  const [session, setSession] = useState<Session>();
  const [fileMode, setFileMode] = useState<"verify" | "restore" | null>(null);
  const verifying = fileMode === "verify";
  const choosingFile = fileMode !== null;
  const [candidate, setCandidate] = useState<Session>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const [conflict, setConflict] = useState(false);
  const existing = expected !== null;
  function lock() {
    generation.current++;
    reset();
  }
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.key !== storageKey && e.key !== null) return;
      if (session || choosingFile) setConflict(true);
      else setExpected(initial());
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [session, choosingFile]);
  useEffect(() => {
    let timer: number;
    let deadline = Date.now() + idle;
    function check() {
      if (Date.now() >= deadline) lock();
    }
    function activity() {
      if (Date.now() >= deadline) {
        lock();
        return;
      }
      deadline = Date.now() + idle;
      clearTimeout(timer);
      timer = window.setTimeout(lock, idle);
    }
    activity();
    const inputs = ["keydown", "pointerdown", "pointermove", "wheel", "input"];
    for (const name of inputs) window.addEventListener(name, activity);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pagehide", lock);
    return () => {
      clearTimeout(timer);
      for (const name of inputs) window.removeEventListener(name, activity);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pagehide", lock);
    };
  }, [!!session, choosingFile, !!candidate]);
  async function run(
    task: () => Promise<Session>,
    mode: "preview" | "unlock" | "write",
    prefix = "",
  ) {
    if (pending.current) {
      setError(
        "Unsaved change. Wait for the current action to finish and retry.",
      );
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    const request = generation.current;
    try {
      const next = await task();
      if (request !== generation.current) return false;
      if (mode === "preview") {
        setCandidate(next);
        return true;
      }
      if (mode === "write")
        await commit(
          expected ?? null,
          next.raw,
          () => request === generation.current,
        );
      else if (read() !== next.raw)
        throw new VaultError("Journal changed. Reload and unlock again.");
      if (request !== generation.current) return false;
      setExpected(next.raw);
      setSession(next);
      setCandidate(undefined);
      setFileMode(null);
      setConflict(false);
      return true;
    } catch (e) {
      if (request === generation.current)
        setError(
          prefix +
            (e instanceof VaultError
              ? e.message
              : "Unable to complete this action. Check file or browser permissions."),
        );
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const alert = (
    <>
      {conflict && (
        <p role="alert">
          Storage changed in another tab. Export this copy if needed, then
          reload. <button onClick={() => location.reload()}>Reload</button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {busy && <small role="status">Working…</small>}
    </>
  );
  const warnings = (
    <p>
      Private browsing and clearing site data can erase your journal. Save
      encrypted backups outside the project before changing devices, browsers or
      site addresses. A forgotten passphrase cannot be reset.
    </p>
  );
  const problem =
    expected === undefined
      ? "Enable browser storage and reload."
      : !window.isSecureContext || !globalThis.crypto?.subtle
        ? "Open the journal on HTTPS or localhost with Web Crypto enabled."
        : !navigator.locks?.request
          ? "Web Locks are unavailable. Open this site in a compatible browser before saving."
          : null;
  if (!session || choosingFile) {
    const creating = !existing && !choosingFile;
    const info = candidate && summary(candidate.data);
    return (
      <div className="gate">
        <section className="panel">
          <div className="brand">
            <span>
              <ChartCandlestick />
            </span>
            Trade Tracker
          </div>
          <h1>
            {verifying
              ? "Verify backup"
              : choosingFile
                ? "Restore backup"
                : creating
                  ? "Create your journal"
                  : "Unlock journal"}
          </h1>
          {problem ? (
            <>
              <p role="alert">{problem}</p>
              {expected && (
                <button onClick={() => download(expected)}>
                  Export current encrypted copy
                </button>
              )}
            </>
          ) : (
            <>
              {verifying && !candidate && (
                <p>
                  Choose your saved .journal file and enter its passphrase. This
                  checks the file locally without replacing your journal.
                </p>
              )}
              {candidate && info ? (
                <div className="backup-review">
                  {verifying && session && (
                    <p role="status">
                      {sameJournal(session.data, candidate.data)
                        ? "Verified. This file matches the open journal."
                        : "This file is valid, but its records or settings differ from the open journal."}{" "}
                      No data was changed.
                    </p>
                  )}
                  <p>{info.range}</p>
                  <p>
                    {candidate.data.journal.accounts.length} accounts ·{" "}
                    {
                      candidate.data.journal.fills.filter(
                        (f) => f.source === "delta",
                      ).length
                    }{" "}
                    fills · {info.open} open positions · {info.closed} closed
                    trades · {candidate.data.currency}
                  </p>
                  {candidate.data.lastExport && (
                    <p>
                      Last export requested ·{" "}
                      {new Date(candidate.data.lastExport).toLocaleString()}
                    </p>
                  )}
                  {!verifying && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(
                          () => seal(candidate, candidate.data),
                          "write",
                          "Restore failed. ",
                        );
                      }}
                    >
                      {existing && (
                        <button
                          type="button"
                          onClick={() => download(expected!)}
                        >
                          Export current encrypted copy
                        </button>
                      )}
                      <p>
                        The restored journal will use the backup passphrase.
                      </p>
                      <label className="confirm">
                        <input type="checkbox" required />
                        {existing
                          ? "I understand this will replace all current journal data."
                          : "I want to restore this journal on this device."}
                      </label>
                      <button className="primary" disabled={busy || conflict}>
                        {existing ? "Replace journal" : "Confirm restore"}
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <form
                  key={fileMode ?? (creating ? "create" : "unlock")}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const values = new FormData(form);
                    const phrase = String(values.get("phrase"));
                    if (creating && phrase !== values.get("repeat")) {
                      setError("Passphrases do not match.");
                      return;
                    }
                    for (const input of form.querySelectorAll(
                      'input[type="password"]',
                    ))
                      (input as HTMLInputElement).value = "";
                    if (choosingFile) {
                      const file = values.get("backup") as File;
                      if (file.size > 32 * 1024 * 1024) {
                        setError("Backup exceeds 32 MB.");
                        return;
                      }
                      void run(
                        async () => unlock(await file.text(), phrase),
                        "preview",
                      );
                    } else if (creating)
                      void run(() => create(phrase), "write");
                    else void run(() => unlock(expected!, phrase), "unlock");
                  }}
                >
                  {choosingFile ? (
                    <label>
                      Encrypted backup
                      <input
                        name="backup"
                        type="file"
                        accept=".journal"
                        required
                      />
                    </label>
                  ) : (
                    <p>
                      {creating
                        ? "Choose a unique passphrase of at least 12 characters. Your journal is encrypted on this device."
                        : "Enter the passphrase for this browser’s local journal."}
                    </p>
                  )}
                  <label>
                    {choosingFile ? "Backup passphrase" : "Passphrase"}
                    <input
                      type="password"
                      name="phrase"
                      autoComplete={
                        creating ? "new-password" : "current-password"
                      }
                      required
                    />
                  </label>
                  {creating && (
                    <label>
                      Confirm passphrase
                      <input
                        type="password"
                        name="repeat"
                        autoComplete="new-password"
                        required
                      />
                    </label>
                  )}
                  <button className="primary" disabled={busy || conflict}>
                    <LockKeyhole size={17} />
                    {verifying
                      ? "Check file"
                      : choosingFile
                        ? "Preview backup"
                        : creating
                          ? "Create journal"
                          : "Unlock"}
                  </button>
                </form>
              )}
              {alert}
              <button
                disabled={busy}
                onClick={() => {
                  setError("");
                  setCandidate(undefined);
                  setFileMode(choosingFile ? null : "restore");
                }}
              >
                {verifying
                  ? "Back to Settings"
                  : choosingFile
                    ? "Cancel restore"
                    : "Restore encrypted backup"}
              </button>
            </>
          )}
          {session && <button onClick={lock}>Lock journal</button>}
          {warnings}
        </section>
      </div>
    );
  }
  const { data } = session;
  const last = data.lastExport ? new Date(data.lastExport) : null;
  const monthEnd =
    today().slice(0, 7) !== move(today(), 1).slice(0, 7) &&
    (!last || today(last) !== today());
  const notice = (
    <div className="vault-notice">
      {alert}
      {(monthEnd || data.changed) && (
        <a href="#Settings">
          {monthEnd ? "Month-end backup due" : "Changes since last backup"} ·
          Export in Settings
        </a>
      )}
    </div>
  );
  const backup = (
    <div className="backup">
      <h3>Encrypted backups</h3>
      <p>Last export requested · {last ? last.toLocaleString() : "Never"}</p>
      <p>
        Auto-lock after 15 minutes of inactivity. Locking discards unsubmitted
        drafts.
      </p>
      <button
        disabled={busy}
        onClick={() =>
          void run(
            async () => {
              const exported = await seal(session, {
                ...data,
                lastExport: new Date().toISOString(),
                changed: false,
              });
              download(exported.raw);
              return exported;
            },
            "write",
            "Export status not saved. ",
          )
        }
      >
        <Download size={16} />
        Export encrypted backup
      </button>
      <p>
        Check that the dated .journal file was saved outside your project. The
        export time only records the download request.
      </p>
      <button
        disabled={busy}
        onClick={() => {
          setFileMode("verify");
          setError("");
        }}
      >
        Verify backup
      </button>
      <button
        disabled={busy || conflict}
        onClick={() => {
          setFileMode("restore");
          setError("");
        }}
      >
        Restore encrypted backup
      </button>
      {warnings}
    </div>
  );
  return children({
    data,
    lock,
    backup,
    notice,
    save: (patch) =>
      run(
        () => seal(session, { ...data, ...patch, changed: true }),
        "write",
        "Unsaved change. ",
      ),
  });
}
