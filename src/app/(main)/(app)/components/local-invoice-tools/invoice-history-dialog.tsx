"use client";

import dayjs from "dayjs";
import { FolderOpenIcon, Trash2Icon } from "lucide-react";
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
  isLoading,
  onFetchHistory,
  onLoad,
  onDelete,
}: InvoiceHistoryDialogProps) {
  // Deleting is permanent, so it waits for a confirmation
  const [recordPendingDelete, setRecordPendingDelete] =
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
              No saved invoices yet. Use &ldquo;Save to history&rdquo; to keep
              the current one.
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
                      variant="ghost"
                      size="icon"
                      aria-label={`Load ${record.label}`}
                      title="Load into the form"
                      onClick={() => {
                        onLoad(record.invoiceData);
                        onOpenChange(false);
                      }}
                    >
                      <FolderOpenIcon className="size-4" />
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
        </DialogContent>
      </Dialog>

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
