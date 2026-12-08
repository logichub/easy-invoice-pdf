import fs from "fs/promises";
import { join } from "path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { invoiceSchema } from "@/app/schema";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";

const DATA_DIR = join(process.cwd(), "data");
const DATA_FILE = join(DATA_DIR, "invoice-history.json");

const historyRecordSchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  label: z.string(),
  invoiceData: invoiceSchema,
});

const historyFileSchema = z.array(historyRecordSchema);

async function readHistoryFile() {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    const result = historyFileSchema.safeParse(parsed);
    if (!result.success) return [];
    return result.data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    return [];
  }
}

async function writeHistoryFile(records: z.infer<typeof historyFileSchema>) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(records, null, 2), "utf-8");
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  // The history file holds the user's private invoices: local dev only.
  const notAllowed = rejectUnlessLocalDevServer();
  if (notAllowed) return notAllowed;

  try {
    const records = await readHistoryFile();
    const filtered = records.filter((r) => r.id !== params.id);

    if (filtered.length === records.length) {
      return NextResponse.json({ error: "Record not found" }, { status: 404 });
    }

    await writeHistoryFile(filtered);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[invoice-history/[id]] DELETE error:", error);
    return NextResponse.json(
      { error: "Failed to delete record" },
      { status: 500 },
    );
  }
}
