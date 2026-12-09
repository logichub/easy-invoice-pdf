import type { InvoiceData } from "@/app/schema";

/**
 * Renders `invoiceData` to a PDF, the same way the page's preview and download do
 * (same templates, same QR code), but on demand and only for this invoice.
 *
 * Used by "Email invoice" so the attachment is always built from the form as it is
 * at the moment of sending. The shared preview instance can briefly hold the
 * previous version while a newer render is still running (react-pdf lets a
 * running render finish and publish its blob), which is harmless for a preview
 * but not for an email to a client.
 *
 * Everything heavy is imported on demand, so the PDF engine stays out of the
 * page's first chunk (as in `lazy-invoice-pdf-generator.tsx`). This is a one-off
 * `pdf().toBlob()`, not a second `usePDF`, so it does not re-render the page's
 * shared instance.
 */
export async function renderInvoicePdfBlob(
  invoiceData: InvoiceData,
): Promise<Blob> {
  const [
    { pdf },
    { InvoicePdfTemplate },
    { StripeInvoicePdfTemplate },
    { generateQrCodeDataUrl },
  ] = await Promise.all([
    import("@react-pdf/renderer/lib/react-pdf.browser"),
    import("@/app/(main)/(app)/components/invoice-templates/invoice-pdf-default-template"),
    import("@/app/(main)/(app)/components/invoice-templates/invoice-pdf-stripe-template"),
    import("@/app/(main)/(app)/utils/generate-qr-code-data-url"),
  ]);

  // Same rule as the page: a QR code only when there is data and it is switched on
  const qrCodeDataUrl =
    invoiceData.qrCodeData && invoiceData.qrCodeIsVisible
      ? await generateQrCodeDataUrl(invoiceData.qrCodeData)
      : "";

  const document =
    invoiceData.template === "stripe" ? (
      <StripeInvoicePdfTemplate
        invoiceData={invoiceData}
        qrCodeDataUrl={qrCodeDataUrl}
      />
    ) : (
      <InvoicePdfTemplate
        invoiceData={invoiceData}
        qrCodeDataUrl={qrCodeDataUrl}
      />
    );

  return pdf(document).toBlob();
}
