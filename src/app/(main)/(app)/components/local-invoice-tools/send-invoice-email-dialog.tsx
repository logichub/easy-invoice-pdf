"use client";

import { useState, type RefObject } from "react";
import { toast } from "sonner";

import { useInvoicePdfInstance } from "@/app/(main)/(app)/contexts/invoice-pdf-instance-context";
import type { InvoiceData } from "@/app/schema";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { getCurrentInvoice, isSameInvoice } from "./current-invoice";
import { readServerError } from "./use-invoice-history";

interface SendInvoiceEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceDataState: InvoiceData;
  currentInvoiceFormDataRef: RefObject<(() => InvoiceData | null) | null>;
  isMobile: boolean;
}

/**
 * Emails the invoice PDF the page already rendered (the same file as the download)
 * through the local-only `/api/send-invoice-email` route.
 */
export function SendInvoiceEmailDialog({
  open,
  onOpenChange,
  invoiceDataState,
  currentInvoiceFormDataRef,
  isMobile,
}: SendInvoiceEmailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Email invoice</DialogTitle>
          <DialogDescription>
            Sends the PDF shown in the preview, from your Resend address.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while the dialog is open, so the recipient starts from the
            buyer's current email every time it opens */}
        <SendInvoiceEmailForm
          onClose={() => onOpenChange(false)}
          invoiceDataState={invoiceDataState}
          currentInvoiceFormDataRef={currentInvoiceFormDataRef}
          isMobile={isMobile}
        />
      </DialogContent>
    </Dialog>
  );
}

interface SendInvoiceEmailFormProps {
  onClose: () => void;
  invoiceDataState: InvoiceData;
  currentInvoiceFormDataRef: RefObject<(() => InvoiceData | null) | null>;
  isMobile: boolean;
}

function SendInvoiceEmailForm({
  onClose,
  invoiceDataState,
  currentInvoiceFormDataRef,
  isMobile,
}: SendInvoiceEmailFormProps) {
  const pdf = useInvoicePdfInstance();
  const [recipientEmail, setRecipientEmail] = useState(
    () => invoiceDataState.buyer.email ?? "",
  );
  const [isSending, setIsSending] = useState(false);

  const toastPosition = isMobile ? "top-center" : "bottom-right";

  const handleSend = async () => {
    const currentInvoice = getCurrentInvoice({
      currentInvoiceFormDataRef,
      invoiceDataState,
    });

    if (!currentInvoice) {
      toast.error("Unable to send the invoice", {
        id: "send-invoice-form-errors-toast",
        description: "Fix the errors in the invoice form first.",
        position: toastPosition,
        duration: 6000,
      });
      return;
    }

    // The PDF is rendered from the committed invoice: only send it once it matches
    // the form, so the attachment is exactly what is on screen.
    const isPdfCurrent =
      isSameInvoice({ current: currentInvoice, committed: invoiceDataState }) &&
      !pdf.loading &&
      !pdf.error &&
      pdf.blob !== null;

    if (!isPdfCurrent || !pdf.blob) {
      toast.info("The PDF is still updating", {
        id: "send-invoice-pdf-updating-toast",
        description: "Try again in a moment.",
        position: toastPosition,
        duration: 4000,
      });
      return;
    }

    setIsSending(true);
    try {
      const response = await fetch("/api/send-invoice-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceData: currentInvoice,
          recipientEmail: recipientEmail.trim(),
          pdfBase64: await blobToBase64(pdf.blob),
        }),
      });

      if (!response.ok) {
        throw new Error(await readServerError(response));
      }

      toast.success("Invoice sent", {
        description: `Emailed to ${recipientEmail.trim() || currentInvoice.buyer.email}`,
        position: toastPosition,
        duration: 5000,
      });
      // Close only on success, so a failed send keeps the address for a retry
      onClose();
    } catch (error) {
      console.error("[SendInvoiceEmailDialog]", error);
      toast.error("The invoice was not sent", {
        description: error instanceof Error ? error.message : "Try again.",
        position: toastPosition,
        duration: 8000,
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <form
      className="space-y-2 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSend();
      }}
    >
      <Label htmlFor="local-send-invoice-recipient">Recipient email</Label>
      <Input
        id="local-send-invoice-recipient"
        type="email"
        autoComplete="email"
        placeholder="client@example.com"
        value={recipientEmail}
        onChange={(event) => setRecipientEmail(event.target.value)}
      />
      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isSending || !recipientEmail.trim()}>
          {isSending ? "Sending…" : "Send"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Base64 of a blob, without the `data:` URL prefix. */
async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  // Chunked: String.fromCharCode with a whole PDF as arguments overflows the stack
  const chunkSize = 32_768;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}
