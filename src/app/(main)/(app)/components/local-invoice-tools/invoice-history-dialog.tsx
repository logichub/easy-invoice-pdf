"use client";

import dayjs from "dayjs";
import { Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import type { InvoiceData } from "@/app/schema";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { InvoiceHistoryRecord } from "@/lib/invoice-history-store";

interface InvoiceHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  records: InvoiceHistoryRecord[];
  /** Saved invoices that no longer match the invoice format (kept on disk, not listed). */
  hiddenCount: number;
  isLoading: boolean;
  onFetchHistory: () => Promise<void>;
  onLoad: (invoiceData: InvoiceData) => void;
  onDelete: (id: string) => void;
}

/** Saved invoices on this machine, newest first, with load and (confirmed) delete. */
export function InvoiceHistoryDialog({
  open,
  onOpenChange,
  records,
  hiddenCount,
  isLoading,
  onFetchHistory,
  onLoad,
  onDelete,
}: InvoiceHistoryDialogProps) {
  // Deleting is permanent and opening replaces the editor, so both ask first
  const [recordPendingDelete, setRecordPendingDelete] =
    useState<InvoiceHistoryRecord | null>(null);
  const [recordPendingOpen, setRecordPendingOpen] =
    useState<InvoiceHistoryRecord | null>(null);

  useEffect(() => {
    if (open) {
      void onFetchHistory();
    }
  }, [open, onFetchHistory]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Saved invoices</DialogTitle>
            <DialogDescription>Stored on this computer only.</DialogDescription>
          </DialogHeader>

          {isLoading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading…</p>
          ) : records.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No saved invoices yet. Use &ldquo;Save invoice&rdquo; to keep the
              one in the editor.
            </p>
          ) : (
            <ul className="-mx-2 flex-1 divide-y divide-slate-100 overflow-y-auto">
              {[...records].reverse().map((record) => (
                <li
                  key={record.id}
                  className="flex items-center justify-between gap-2 px-2 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {record.label}
                    </p>
                    <p className="text-xs text-slate-500">
                      {dayjs(record.savedAt).format("MMM D, YYYY [at] HH:mm")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Open ${record.label}`}
                      onClick={() => setRecordPendingOpen(record)}
                    >
                      Open
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${record.label}`}
                      title="Delete"
                      className="text-slate-500 hover:text-red-600"
                      onClick={() => setRecordPendingDelete(record)}
                    >
                      <Trash2Icon className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {hiddenCount > 0 ? (
            <p className="text-xs text-slate-500">
              {hiddenCount === 1
                ? "1 saved invoice is not listed because it no longer matches the invoice format. It is still kept in data/invoice-history.json."
                : `${hiddenCount} saved invoices are not listed because they no longer match the invoice format. They are still kept in data/invoice-history.json.`}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={recordPendingOpen !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setRecordPendingOpen(null);
          }
        }}
      >
        <AlertDialogContent data-testid="confirm-open-history-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Open this saved invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold">{recordPendingOpen?.label}</span>{" "}
              will replace the invoice in the editor. Save the current one first
              if you want to keep it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (recordPendingOpen) {
                  onLoad(recordPendingOpen.invoiceData);
                  onOpenChange(false);
                }
                setRecordPendingOpen(null);
              }}
            >
              Open invoice
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={recordPendingDelete !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setRecordPendingDelete(null);
          }
        }}
      >
        <AlertDialogContent data-testid="confirm-delete-history-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this saved invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold">
                {recordPendingDelete?.label}
              </span>{" "}
              will be removed from your saved invoices. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (recordPendingDelete) {
                  onDelete(recordPendingDelete.id);
                }
                setRecordPendingDelete(null);
              }}
              className="bg-red-600 text-white hover:bg-red-600/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
