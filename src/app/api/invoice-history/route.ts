import { invoiceSchema } from "@/app/schema";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";
import fs from "fs/promises";
import { join } from "path";
import { NextResponse } from "next/server";
import { z } from "zod";

const DATA_DIR = join(process.cwd(), "data");
const DATA_FILE = join(DATA_DIR, "invoice-history.json");

const historyRecordSchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  label: z.string(),
  invoiceData: invoiceSchema,
});

export type InvoiceHistoryRecord = z.infer<typeof historyRecordSchema>;

const historyFileSchema = z.array(historyRecordSchema);

async function readHistoryFile(): Promise<InvoiceHistoryRecord[]> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    const result = historyFileSchema.safeParse(parsed);
    if (!result.success) {
      console.error(
        "[invoice-history] Corrupted history file, resetting:",
        result.error,
      );
      return [];
    }
    return result.data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    console.error("[invoice-history] Failed to read history file:", err);
    return [];
  }
}

async function writeHistoryFile(
  records: InvoiceHistoryRecord[],
): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(records, null, 2), "utf-8");
}

// The history file holds the user's private invoices: local dev only.
export async function GET() {
  const notAllowed = rejectUnlessLocalDevServer();
  if (notAllowed) return notAllowed;

  try {
    const records = await readHistoryFile();
    return NextResponse.json(records);
  } catch (error) {
    console.error("[invoice-history] GET error:", error);
    return NextResponse.json(
      { error: "Failed to read invoice history" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const notAllowed = rejectUnlessLocalDevServer();
  if (notAllowed) return notAllowed;

  try {
    const body: unknown = await req.json();
    const record = historyRecordSchema.parse(body);
    const records = await readHistoryFile();
    records.push(record);
    await writeHistoryFile(records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error("[invoice-history] POST error:", error);
    return NextResponse.json(
      { error: "Failed to save invoice to history" },
      { status: 500 },
    );
  }
}
