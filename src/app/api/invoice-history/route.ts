import { NextResponse } from "next/server";

import {
  addHistoryRecord,
  historyRecordSchema,
  HistoryFileCorruptError,
  listHistoryRecords,
} from "@/lib/invoice-history-store";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";

// The history file holds the user's private invoices: local dev only.
export async function GET(req: Request) {
  const notAllowed = rejectUnlessLocalDevServer(req);
  if (notAllowed) return notAllowed;

  try {
    const { records, hiddenCount } = await listHistoryRecords();
    // Saved invoices that no longer match the invoice format are kept on disk
    // but not listed; the UI uses this count to say so.
    return NextResponse.json(records, {
      headers: { "X-Hidden-Records": String(hiddenCount) },
    });
  } catch (error) {
    console.error("[invoice-history] GET error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof HistoryFileCorruptError
            ? error.message
            : "Failed to read invoice history",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const notAllowed = rejectUnlessLocalDevServer(req);
  if (notAllowed) return notAllowed;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsedRecord = historyRecordSchema.safeParse(body);
  if (!parsedRecord.success) {
    return NextResponse.json(
      { error: "Invalid invoice history record" },
      { status: 400 },
    );
  }

  try {
    await addHistoryRecord(parsedRecord.data);
    return NextResponse.json(parsedRecord.data, { status: 201 });
  } catch (error) {
    console.error("[invoice-history] POST error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof HistoryFileCorruptError
            ? error.message
            : "Failed to save invoice to history",
      },
      { status: 500 },
    );
  }
}
