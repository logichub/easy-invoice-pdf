"use client";

import { useState, useCallback, useRef } from "react";
import { toast } from "sonner";
import type { InvoiceHistoryRecord } from "@/lib/invoice-history-store";
import type { InvoiceData } from "@/app/schema";

export function useInvoiceHistory(isMobile: boolean) {
  const [records, setRecords] = useState<InvoiceHistoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Ref (not state) so a fast double-click is blocked before React re-renders
  const isSavingRef = useRef(false);

  const toastPosition = isMobile ? "top-center" : "bottom-right";

  const fetchHistory = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/invoice-history");
      if (!res.ok) throw new Error("Failed to fetch");
      const data = (await res.json()) as InvoiceHistoryRecord[];
      setRecords(data);
    } catch (error) {
      console.error("[useInvoiceHistory] fetchHistory error:", error);
      toast.error("Failed to load invoice history", {
        position: toastPosition,
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [toastPosition]);

  const saveToHistory = useCallback(
    async (invoiceData: InvoiceData) => {
      if (isSavingRef.current) return;
      isSavingRef.current = true;
      setIsSaving(true);

      const invoiceNum = invoiceData.invoiceNumberObject?.value ?? "";
      const buyerName = invoiceData.buyer?.name ?? "";
      const label =
        [invoiceNum, buyerName].filter(Boolean).join(" — ") ||
        "Untitled Invoice";

      const record: InvoiceHistoryRecord = {
        id: Date.now().toString(),
        savedAt: new Date().toISOString(),
        label,
        invoiceData,
      };

      try {
        const res = await fetch("/api/invoice-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record),
        });
        if (!res.ok) throw new Error("Failed to save");
        setRecords((prev) => [...prev, record]);
        toast.success("Invoice saved to history", {
          description: label,
          position: toastPosition,
          duration: 3000,
        });
      } catch (error) {
        console.error("[useInvoiceHistory] saveToHistory error:", error);
        toast.error("Failed to save invoice to history", {
          position: toastPosition,
          duration: 4000,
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
        const res = await fetch(`/api/invoice-history/${id}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("Failed to delete");
        setRecords((prev) => prev.filter((r) => r.id !== id));
        toast.success("Invoice removed from history", {
          position: toastPosition,
          duration: 3000,
        });
      } catch (error) {
        console.error("[useInvoiceHistory] deleteFromHistory error:", error);
        toast.error("Failed to remove invoice from history", {
          position: toastPosition,
          duration: 4000,
        });
      }
    },
    [toastPosition],
  );

  return {
    records,
    isLoading,
    isSaving,
    isOpen,
    setIsOpen,
    fetchHistory,
    saveToHistory,
    deleteFromHistory,
  };
}
