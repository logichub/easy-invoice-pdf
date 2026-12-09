import fs from "node:fs/promises";
import { dirname, join } from "node:path";

import * as z from "zod";

import { invoiceSchema } from "@/app/schema";

/**
 * Local invoice history, stored as a JSON array in data/invoice-history.json.
 *
 * The file holds the user's real invoices, so this module never loses data:
 * - An unreadable or unparseable file is an error (HistoryFileCorruptError);
 *   it is never treated as "empty" and is never overwritten.
 * - Entries that fail today's schema (e.g. saved before a schema change) are
 *   hidden from the list but kept on disk untouched.
 * - Writes go to a temp file in the same folder and are then renamed over the
 *   history file, so a crash or a concurrent read never sees a half-written file.
 * - All read-modify-write operations are serialised.
 */

const HISTORY_FILE = join(process.cwd(), "data", "invoice-history.json");

export const historyRecordSchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  label: z.string(),
  invoiceData: invoiceSchema,
});

export type InvoiceHistoryRecord = z.infer<typeof historyRecordSchema>;

export class HistoryFileCorruptError extends Error {
  constructor(cause: unknown) {
    super(
      "The invoice history file could not be read. It has not been modified.",
      { cause },
    );
    this.name = "HistoryFileCorruptError";
  }
}

async function readRawEntries(): Promise<unknown[]> {
  let raw: string;

  try {
    raw = await fs.readFile(HISTORY_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw new HistoryFileCorruptError(error);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new HistoryFileCorruptError(error);
  }

  if (!Array.isArray(parsed)) {
    throw new HistoryFileCorruptError(new Error("Expected a JSON array"));
  }

  return parsed as unknown[];
}

/** Errors Windows raises while another process briefly holds the file open. */
const TRANSIENT_LOCK_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const RENAME_ATTEMPTS = 5;

async function writeRawEntriesAtomically(entries: unknown[]): Promise<void> {
  await fs.mkdir(dirname(HISTORY_FILE), { recursive: true });

  const tempFile = `${HISTORY_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempFile, JSON.stringify(entries, null, 2), "utf8");

  try {
    await renameWithRetry({ from: tempFile, to: HISTORY_FILE });
  } catch (error) {
    // The history file itself is untouched; do not leave the temp copy behind
    await fs.unlink(tempFile).catch(() => undefined);
    throw error;
  }
}

interface RenameWithRetryOptions {
  from: string;
  to: string;
}

/**
 * On Windows, replacing a file fails while antivirus, the search indexer or an
 * editor has it open for a moment. Retry briefly before giving up.
 */
async function renameWithRetry({ from, to }: RenameWithRetryOptions) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (attempt >= RENAME_ATTEMPTS || !TRANSIENT_LOCK_CODES.has(code)) {
        throw error;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 50 * attempt);
      });
    }
  }
}

/*
 * Serialise mutations. Kept on globalThis so every route module (and dev-mode
 * hot reloads) share one queue within the server process.
 */
const globalForHistory = globalThis as typeof globalThis & {
  __invoiceHistoryQueue?: Promise<unknown>;
};

function runExclusive<T>(operation: () => Promise<T>): Promise<T> {
  const previous = globalForHistory.__invoiceHistoryQueue ?? Promise.resolve();
  const next = previous.then(operation, operation);
  // Keep the chain alive even if this operation fails
  globalForHistory.__invoiceHistoryQueue = next.catch(() => undefined);
  return next;
}

function entryId(entry: unknown): string | undefined {
  if (entry && typeof entry === "object" && "id" in entry) {
    const { id } = entry as { id: unknown };
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

interface HistoryListing {
  /** Records that match the current invoice schema. */
  records: InvoiceHistoryRecord[];
  /** Saved entries that no longer match it: hidden from the list, kept on disk. */
  hiddenCount: number;
}

/** Records that match the current schema; invalid entries are skipped (and kept on disk). */
export function listHistoryRecords(): Promise<HistoryListing> {
  return runExclusive(async () => {
    const entries = await readRawEntries();
    const records: InvoiceHistoryRecord[] = [];
    let skipped = 0;

    for (const entry of entries) {
      const result = historyRecordSchema.safeParse(entry);
      if (result.success) {
        records.push(result.data);
      } else {
        skipped += 1;
      }
    }

    if (skipped > 0) {
      console.error(
        `[invoice-history] ${skipped} saved record(s) do not match the current invoice schema and are hidden (kept on disk).`,
      );
    }

    return { records, hiddenCount: skipped };
  });
}

export function addHistoryRecord(record: InvoiceHistoryRecord): Promise<void> {
  return runExclusive(async () => {
    const entries = await readRawEntries();
    entries.push(record);
    await writeRawEntriesAtomically(entries);
  });
}

/** Returns false when no entry has the given id. */
export function deleteHistoryRecord(id: string): Promise<boolean> {
  return runExclusive(async () => {
    const entries = await readRawEntries();
    const remaining = entries.filter((entry) => entryId(entry) !== id);

    if (remaining.length === entries.length) {
      return false;
    }

    await writeRawEntriesAtomically(remaining);
    return true;
  });
}
