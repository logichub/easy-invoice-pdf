"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import type { InvoiceData } from "@/app/schema";
import type { InvoiceHistoryRecord } from "@/lib/invoice-history-store";

interface UseInvoiceHistoryOptions {
  isMobile: boolean;
}

/** Client side of the local invoice history (`/api/invoice-history`). */
export function useInvoiceHistory({ isMobile }: UseInvoiceHistoryOptions) {
  const [records, setRecords] = useState<InvoiceHistoryRecord[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // A ref as well as state, so a fast double-click is blocked before React re-renders
  const isSavingRef = useRef(false);

  const toastPosition = isMobile ? "top-center" : "bottom-right";

  const fetchHistory = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/invoice-history");
      if (!response.ok) {
        throw new Error(await readServerError(response));
      }
      setRecords((await response.json()) as InvoiceHistoryRecord[]);
      setHiddenCount(
        Number(response.headers.get("X-Hidden-Records") ?? 0) || 0,
      );
    } catch (error) {
      console.error("[useInvoiceHistory] fetchHistory error:", error);
      toast.error("Could not load saved invoices", {
        description: error instanceof Error ? error.message : undefined,
        position: toastPosition,
        duration: 6000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [toastPosition]);

  const saveToHistory = useCallback(
    async (invoiceData: InvoiceData) => {
      if (isSavingRef.current) {
        return;
      }
      isSavingRef.current = true;
      setIsSaving(true);

      const label =
        [invoiceData.invoiceNumberObject?.value, invoiceData.buyer?.name]
          .filter(Boolean)
          .join(" · ") || "Untitled invoice";

      const record: InvoiceHistoryRecord = {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        label,
        invoiceData,
      };

      try {
        const response = await fetch("/api/invoice-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record),
        });
        if (!response.ok) {
          throw new Error(await readServerError(response));
        }
        setRecords((previous) => [...previous, record]);
        toast.success("Added to saved invoices", {
          description: label,
          position: toastPosition,
          duration: 3000,
        });
      } catch (error) {
        console.error("[useInvoiceHistory] saveToHistory error:", error);
        toast.error("Could not save the invoice", {
          description: error instanceof Error ? error.message : undefined,
          position: toastPosition,
          duration: 6000,
        });
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);
      }
    },
    [toastPosition],
  );

  const deleteFromHistory = useCallback(
    async (id: string) => {
      try {
        const response = await fetch(
          `/api/invoice-history/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        if (!response.ok) {
          throw new Error(await readServerError(response));
        }
        setRecords((previous) => previous.filter((record) => record.id !== id));
        toast.success("Removed from saved invoices", {
          position: toastPosition,
          duration: 3000,
        });
      } catch (error) {
        console.error("[useInvoiceHistory] deleteFromHistory error:", error);
        toast.error("Could not remove the invoice", {
          description: error instanceof Error ? error.message : undefined,
          position: toastPosition,
          duration: 6000,
        });
      }
    },
    [toastPosition],
  );

  return {
    records,
    hiddenCount,
    isLoading,
    isSaving,
    fetchHistory,
    saveToHistory,
    deleteFromHistory,
  };
}

/** The `{ error }` message the local API routes return, or a generic one. */
export async function readServerError(response: Response) {
  const body: unknown = await response.json().catch(() => null);

  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }

  return `Request failed with status ${response.status}`;
}
