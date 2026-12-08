"use client";

import type { InvoiceHistoryRecord } from "@/lib/invoice-history-store";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import dayjs from "dayjs";
import { ClockIcon, FolderOpenIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

interface InvoiceHistoryPanelProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  records: InvoiceHistoryRecord[];
  isLoading: boolean;
  onLoad: (invoiceData: InvoiceData) => void;
  onDelete: (id: string) => void;
  onFetchHistory: () => Promise<void>;
}

export function InvoiceHistoryPanel({
  isOpen,
  onOpenChange,
  records,
  isLoading,
  onLoad,
  onDelete,
  onFetchHistory,
}: InvoiceHistoryPanelProps) {
  // Record awaiting delete confirmation (deleting is permanent)
  const [recordPendingDelete, setRecordPendingDelete] =
    useState<InvoiceHistoryRecord | null>(null);

  useEffect(() => {
    if (isOpen) {
      void onFetchHistory();
    }
  }, [isOpen, onFetchHistory]);

  return (
    <>
      <Sheet open={isOpen} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex w-[360px] flex-col bg-white sm:max-w-[420px]"
          overlayClassName="bg-black/50"
        >
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <ClockIcon className="size-4" />
              Invoice History
            </SheetTitle>
            <SheetDescription>Saved on this machine only</SheetDescription>
          </SheetHeader>

          <div className="mt-4 flex flex-1 flex-col overflow-hidden">
            {isLoading ? (
              <div className="flex flex-1 items-center justify-center">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" />
              </div>
            ) : records.length === 0 ? (
              <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <ClockIcon className="size-10 opacity-30" />
                <div>
                  <p className="text-sm font-medium">No saved invoices</p>
                  <p className="mt-1 text-xs">
                    Click &ldquo;Save to History&rdquo; to save the current
                    invoice.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="flex-1 divide-y divide-gray-100 overflow-y-auto">
                {[...records].reverse().map((record) => (
                  <li
                    key={record.id}
                    className="flex items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {record.label}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {dayjs(record.savedAt).format("MMM D, YYYY [at] HH:mm")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Load invoice"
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
                        title="Delete"
                        className="text-muted-foreground hover:text-red-600"
                        onClick={() => setRecordPendingDelete(record)}
                      >
                        <Trash2Icon className="size-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={recordPendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setRecordPendingDelete(null);
        }}
      >
        <AlertDialogContent data-testid="confirm-delete-history-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this saved invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold">
                {recordPendingDelete?.label}
              </span>{" "}
              will be permanently removed from your invoice history. This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (recordPendingDelete) onDelete(recordPendingDelete.id);
                setRecordPendingDelete(null);
              }}
              className="bg-red-500 text-red-50 hover:bg-red-500/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
