"use client";

import { HistoryIcon, MailIcon, SaveIcon } from "lucide-react";
import { useState, type RefObject } from "react";
import { toast } from "sonner";

import { setAppStorageItem } from "@/app/(main)/(app)/utils/app-local-storage";
import { PDF_DATA_LOCAL_STORAGE_KEY, type InvoiceData } from "@/app/schema";
import { Button } from "@/components/ui/button";

import { getCurrentInvoice } from "./current-invoice";
import { InvoiceHistoryDialog } from "./invoice-history-dialog";
import { SendInvoiceEmailDialog } from "./send-invoice-email-dialog";
import { useInvoiceHistory } from "./use-invoice-history";

/**
 * LogicHub: send email and local invoice history.
 *
 * Backed by API routes that only answer on a local `next dev` server
 * (`src/lib/local-dev-only.ts`), so the toolbar is hidden everywhere else.
 * `NODE_ENV` is inlined into the client bundle by Next.js.
 */
const IS_LOCAL_DEV_SERVER = process.env.NODE_ENV === "development";

interface LocalInvoiceToolsProps {
  /** The page's committed invoice; the PDF preview is rendered from it. */
  invoiceDataState: InvoiceData;
  /** Reads the invoice form at click time (see page.client.tsx). */
  currentInvoiceFormDataRef: RefObject<(() => InvoiceData | null) | null>;
  isMobile: boolean;
  /** Puts a saved invoice into the page and remounts the form with it. */
  onLoadInvoice: (invoiceData: InvoiceData) => void;
}

export function LocalInvoiceTools({
  invoiceDataState,
  currentInvoiceFormDataRef,
  isMobile,
  onLoadInvoice,
}: LocalInvoiceToolsProps) {
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [isHistoryDialogOpen, setIsHistoryDialogOpen] = useState(false);

  const history = useInvoiceHistory({ isMobile });

  if (!IS_LOCAL_DEV_SERVER) {
    return null;
  }

  const handleSaveToHistory = () => {
    const currentInvoice = getCurrentInvoice({
      currentInvoiceFormDataRef,
      invoiceDataState,
    });

    if (!currentInvoice) {
      toast.error("Unable to save the invoice", {
        id: "save-invoice-form-errors-toast",
        description: "Fix the errors in the invoice form first.",
        position: isMobile ? "top-center" : "bottom-right",
        duration: 6000,
      });
      return;
    }

    void history.saveToHistory(currentInvoice);
  };

  const handleLoadInvoice = (invoiceData: InvoiceData) => {
    // The form persists on its own debounce, which does not fire for an outside load
    setAppStorageItem({
      key: PDF_DATA_LOCAL_STORAGE_KEY,
      value: JSON.stringify(invoiceData),
    });
    onLoadInvoice(invoiceData);
  };

  return (
    <div
      data-testid="local-invoice-tools"
      className="mb-3 flex flex-wrap items-center justify-center gap-2 lg:justify-end"
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => setIsEmailDialogOpen(true)}
      >
        <MailIcon className="mr-1.5 size-3.5" aria-hidden="true" />
        Email invoice
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={handleSaveToHistory}
        disabled={history.isSaving}
      >
        <SaveIcon className="mr-1.5 size-3.5" aria-hidden="true" />
        {history.isSaving ? "Saving…" : "Save invoice"}
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setIsHistoryDialogOpen(true)}
      >
        <HistoryIcon className="mr-1.5 size-3.5" aria-hidden="true" />
        Saved invoices
      </Button>

      <SendInvoiceEmailDialog
        open={isEmailDialogOpen}
        onOpenChange={setIsEmailDialogOpen}
        invoiceDataState={invoiceDataState}
        currentInvoiceFormDataRef={currentInvoiceFormDataRef}
        isMobile={isMobile}
      />
      <InvoiceHistoryDialog
        open={isHistoryDialogOpen}
        onOpenChange={setIsHistoryDialogOpen}
        records={history.records}
        hiddenCount={history.hiddenCount}
        isLoading={history.isLoading}
        onFetchHistory={history.fetchHistory}
        onLoad={handleLoadInvoice}
        onDelete={(id) => void history.deleteFromHistory(id)}
      />
    </div>
  );
}
