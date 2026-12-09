import { NextResponse } from "next/server";

import {
  deleteHistoryRecord,
  HistoryFileCorruptError,
} from "@/lib/invoice-history-store";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";

export async function DELETE(
  req: Request,
  // Next 16: route params are a Promise
  { params }: { params: Promise<{ id: string }> },
) {
  // The history file holds the user's private invoices: local dev only.
  const notAllowed = rejectUnlessLocalDevServer(req);
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const wasDeleted = await deleteHistoryRecord(id);

    if (!wasDeleted) {
      return NextResponse.json({ error: "Record not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[invoice-history/[id]] DELETE error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof HistoryFileCorruptError
            ? error.message
            : "Failed to delete record",
      },
      { status: 500 },
    );
  }
}
