import { z } from "zod";
import { importedJournal } from "./imported";
import { report } from "./report";
import { events } from "./records";
import { today } from "./dates";

const text = z.string();
const event = { id: text, account: text, at: text, note: text.optional() };
const currency = z.enum(["INR", "USD"]);
const instrument = z.strictObject({
  id: text,
  market: text,
  contract: text,
  unit: z.enum(["unit", "lot", "contract"]),
  size: text,
  pointValue: text,
  currency: text,
  payoff: text,
});
const journal = z.strictObject({
  accounts: z.array(z.strictObject({ id: text, name: text })).min(1),
  fills: z.array(
    z.strictObject({
      ...event,
      instrument,
      side: z.enum(["buy", "sell"]),
      quantity: text,
      price: text,
      charges: text,
      source: z.enum(["manual", "delta"]),
      sl: text.optional(),
      tp: text.optional(),
      tags: z.array(text).optional(),
      delta: z
        .strictObject({
          order: text.min(1),
          batch: text.min(1),
          gross: text,
          net: text,
          cashflow: text.optional(),
          remaining: text,
          status: text,
          stop: text.optional(),
        })
        .optional(),
    }),
  ),
  capital: z.array(
    z.strictObject({
      ...event,
      kind: z.enum(["opening", "deposit", "withdrawal", "transfer"]),
      amount: text,
      currency: text,
      destination: text.optional(),
    }),
  ),
});
const schema = z.strictObject({
  version: z.literal(1),
  journal,
  importIds: z.array(text.min(1)),
  currency,
  usdInr: z.literal(85),
  lastExport: z.iso.datetime().nullable(),
  changed: z.boolean(),
});
export type Data = z.infer<typeof schema>;
export function empty(): Data {
  return {
    version: 1,
    journal: {
      accounts: [{ id: "Main", name: "Main" }],
      fills: [],
      capital: [],
    },
    importIds: [],
    currency: "INR",
    usdInr: 85,
    lastExport: null,
    changed: false,
  };
}

export class VaultError extends Error {}
function validate(value: unknown) {
  if (
    value &&
    typeof value === "object" &&
    "version" in value &&
    value.version !== 1
  )
    throw new VaultError("Unsupported journal version.");
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new VaultError("Invalid journal data.");
  const data = parsed.data;
  if (new Set(data.importIds).size !== data.importIds.length)
    throw new VaultError("Duplicate import IDs.");
  try {
    report(importedJournal(data.journal));
    report({
      ...data.journal,
      fills: data.journal.fills.filter((f) => f.source === "manual"),
    });
  } catch {
    throw new VaultError(
      "Invalid journal records. Check accounts, dates and amounts.",
    );
  }
  return data;
}
// Both inputs have been normalized by the same strict schema. Export metadata
// and randomized encryption parameters do not affect the journal contents.
export function sameJournal(current: Data, backup: Data) {
  const contents = (data: Data) =>
    JSON.stringify([
      data.version,
      data.currency,
      data.usdInr,
      data.importIds,
      data.journal,
    ]);
  return contents(current) === contents(backup);
}

export function summary(data: Data) {
  const journal = importedJournal(data.journal);
  const rows = events(journal);
  const { positions, stats } = report(journal);
  return {
    range: rows.length
      ? today(new Date(rows[0].at)) +
        " – " +
        today(new Date(rows[rows.length - 1].at))
      : "No dated entries",
    open: positions.length,
    closed: stats.closed,
  };
}

// Version 1 fixes the KDF parameters and cipher. Never accept a work factor from a file.
const encoding = new TextEncoder();
const aad = encoding.encode("trade-tracker/journal/v1");
const envelope = z.strictObject({
  version: z.literal(1),
  salt: text,
  iv: text,
  ciphertext: text,
});
function encode(bytes: Uint8Array) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
function decode(value: string) {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error();
  return bytes;
}
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const source = await crypto.subtle.importKey(
    "raw",
    encoding.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
type Keys = { key: CryptoKey; salt: string };
export type Session = Keys & { raw: string; data: Data };
export async function seal(keys: Keys, input: Data): Promise<Session> {
  const data = validate(input);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    keys.key,
    encoding.encode(JSON.stringify(data)),
  );
  const raw = JSON.stringify({
    version: 1,
    salt: keys.salt,
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(bytes)),
  });
  return { key: keys.key, salt: keys.salt, raw, data };
}
export async function create(passphrase: string) {
  if (passphrase.trim().length < 12)
    throw new VaultError("Choose a passphrase of at least 12 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return seal(
    { key: await derive(passphrase, salt), salt: encode(salt) },
    empty(),
  );
}
export async function unlock(
  raw: string,
  passphrase: string,
): Promise<Session> {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new VaultError("Invalid journal file.");
  }
  if (value?.version !== 1) throw new VaultError("Unsupported file version.");
  const parsed = envelope.safeParse(value);
  if (!parsed.success) throw new VaultError("Invalid encrypted journal.");
  const { salt, iv, ciphertext } = parsed.data;
  try {
    const saltBytes = decode(salt),
      nonce = decode(iv);
    if (saltBytes.length !== 16 || nonce.length !== 12) throw new Error();
    const key = await derive(passphrase, saltBytes);
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: aad },
      key,
      decode(ciphertext),
    );
    return {
      raw,
      key,
      salt,
      data: validate(JSON.parse(new TextDecoder().decode(bytes))),
    };
  } catch (e) {
    if (e instanceof VaultError) throw e;
    throw new VaultError("Incorrect passphrase or damaged journal.");
  }
}

export const storageKey = "trade-tracker.journal";
export function read() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    throw new VaultError(
      "Browser storage is blocked. Enable site storage and reload.",
    );
  }
}
// Serialize the comparison and single atomic replacement across same-origin tabs.
export async function commit(
  expected: string | null,
  raw: string,
  active: () => boolean = () => true,
) {
  if (!navigator.locks)
    throw new VaultError(
      "Browser locking unavailable. Use a current browser on HTTPS or localhost.",
    );
  await navigator.locks.request(storageKey, () => {
    if (!active()) throw new VaultError("Journal locked.");
    if (read() !== expected)
      throw new VaultError(
        "Journal changed in another tab. Reload before editing.",
      );
    try {
      localStorage.setItem(storageKey, raw);
    } catch (e) {
      throw new VaultError(
        e instanceof DOMException && e.name === "QuotaExceededError"
          ? "Storage full. Free space or export a backup."
          : "Storage unavailable. Check browser permissions.",
      );
    }
  });
}
