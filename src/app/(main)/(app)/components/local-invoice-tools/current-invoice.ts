import type { RefObject } from "react";

import { invoiceSchema, type InvoiceData } from "@/app/schema";

interface GetCurrentInvoiceOptions {
  /** Reads the invoice form at click time; `null` while the form has errors, or no reader when the form is not mounted (mobile preview tab). */
  currentInvoiceFormDataRef: RefObject<(() => InvoiceData | null) | null>;
  /** The page's committed invoice (lags the form by the form's debounce). */
  invoiceDataState: InvoiceData;
}

/**
 * What is in the invoice form right now, validated, or `null` when the form has errors.
 *
 * `invoiceDataState` only catches up after the form's debounce, so reading it directly
 * would save or email the previous version of an edit made a moment ago. Mirrors how
 * upstream's "Get link" reads the form.
 */
export function getCurrentInvoice({
  currentInvoiceFormDataRef,
  invoiceDataState,
}: GetCurrentInvoiceOptions): InvoiceData | null {
  const formData = currentInvoiceFormDataRef.current
    ? currentInvoiceFormDataRef.current()
    : invoiceDataState;

  if (!formData) {
    return null;
  }

  const parsed = invoiceSchema.safeParse(formData);

  return parsed.success ? parsed.data : null;
}
