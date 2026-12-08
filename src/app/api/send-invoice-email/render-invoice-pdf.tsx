/**
 * Server-side PDF rendering for /api/send-invoice-email (LogicHub customisation).
 *
 * Kept in its own module so upstream's generate-invoice/render-pdf-on-server.tsx
 * stays close to upstream. Produces the same PDF as the in-browser download:
 * default or Stripe template, payment QR code, and dates localised to the
 * invoice language.
 */
import { PDF_DEFAULT_TEMPLATE_STYLES } from "@/app/(app)/components/invoice-templates/invoice-pdf-default-template";
import { InvoiceBody } from "@/app/(app)/components/invoice-templates/invoice-pdf-default-template/invoice-body";
import { InvoiceQRCode } from "@/app/(app)/components/invoice-templates/common/invoice-qr-code";
import { StripeDueAmount } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-due-amount";
import { StripeFooter } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-footer";
import { StripeInvoiceHeader } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-invoice-header";
import { StripeInvoiceInfo } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-invoice-info";
import { StripeItemsTable } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-items-table";
import { StripeSellerBuyerInfo } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-seller-buyer-info";
import { StripeVatSummaryTableTotals } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-totals";
import { formatCurrency } from "@/app/(app)/utils/format-currency";
import { generateQrCodeDataUrl } from "@/app/(app)/utils/generate-qr-code-data-url";
import { type InvoiceData } from "@/app/schema";
import { INVOICE_PDF_FONTS } from "@/config";

import dayjs from "dayjs";
import "dayjs/locale/en";
import "dayjs/locale/pl";
import "dayjs/locale/de";
import "dayjs/locale/es";
import "dayjs/locale/pt";
import "dayjs/locale/ru";
import "dayjs/locale/uk";
import "dayjs/locale/fr";
import "dayjs/locale/it";
import "dayjs/locale/nl";

// IMPORTANT: use @react-pdf/renderer directly (server build), not the browser build
// eslint-disable-next-line no-restricted-imports
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
  type Styles,
} from "@react-pdf/renderer";

// Fonts must be registered with the server renderer's Font registry; the
// registration in the "use client" template modules is not visible here.
Font.register({
  family: "Open Sans",
  fonts: [
    { src: INVOICE_PDF_FONTS.DEFAULT_TEMPLATE.OPEN_SANS_REGULAR },
    { src: INVOICE_PDF_FONTS.DEFAULT_TEMPLATE.OPEN_SANS_700, fontWeight: 700 },
  ],
});

function DefaultInvoicePdfForServer({
  invoiceData,
  qrCodeDataUrl,
}: {
  invoiceData: InvoiceData;
  qrCodeDataUrl: string;
}) {
  const invoiceNumberLabel = invoiceData?.invoiceNumberObject?.label;
  const invoiceNumberValue = invoiceData?.invoiceNumberObject?.value;

  return (
    <Document title={`${invoiceNumberLabel} ${invoiceNumberValue}`}>
      <Page size="A4" style={PDF_DEFAULT_TEMPLATE_STYLES.page}>
        {/* Locale is set by renderInvoicePdf for the duration of the render */}
        <InvoiceBody
          invoiceData={invoiceData}
          styles={PDF_DEFAULT_TEMPLATE_STYLES}
          shouldLocaliseDates={false}
          qrCodeDataUrl={qrCodeDataUrl}
        />
      </Page>
    </Document>
  );
}

Font.register({
  family: "Inter",
  fonts: [
    {
      src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_REGULAR,
      fontWeight: 400,
      fontStyle: "normal",
    },
    {
      src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_MEDIUM,
      fontWeight: 500,
      fontStyle: "normal",
    },
    {
      src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_SEMIBOLD,
      fontWeight: 600,
      fontStyle: "normal",
    },
  ],
});

// Defined here using the SERVER-side StyleSheet so the server renderer's font/style
// registry is consistent. Importing STRIPE_TEMPLATE_STYLES from the "use client"
// index.tsx would invoke the browser-side Font.register, creating a separate registry
// that the server renderer cannot see.
const STRIPE_STYLES_SERVER = StyleSheet.create({
  page: {
    backgroundColor: "#FFFFFF",
    padding: 0,
    fontFamily: "Inter",
    fontWeight: 400,
    paddingBottom: 30,
  },
  headerBar: { backgroundColor: "#fbbf24", height: 4, width: "100%" },
  content: { paddingLeft: 30, paddingRight: 30, paddingTop: 27 },
  fontSize8: { fontSize: 8 },
  fontSize9: { fontSize: 9 },
  fontSize10: { fontSize: 10 },
  fontSize11: { fontSize: 11 },
  fontSize12: { fontSize: 12 },
  fontSize14: { fontSize: 14 },
  fontSize16: { fontSize: 16 },
  fontSize18: { fontSize: 18 },
  fontSize24: { fontSize: 24 },
  fontRegular: { fontFamily: "Inter", fontWeight: 400 },
  fontMedium: { fontFamily: "Inter", fontWeight: 500 },
  fontBold: { fontFamily: "Inter", fontWeight: 600 },
  textGray: { color: "#6b7280" },
  textDark: { color: "#111827" },
  row: { flexDirection: "row", alignItems: "center" },
  spaceBetween: {
    display: "flex",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  mb1: { marginBottom: 1 },
  mb2: { marginBottom: 2 },
  mb3: { marginBottom: 3 },
  mb4: { marginBottom: 4 },
  mb8: { marginBottom: 8 },
  mb12: { marginBottom: 12 },
  mb16: { marginBottom: 16 },
  mb20: { marginBottom: 20 },
  mb24: { marginBottom: 24 },
  mt2: { marginTop: 2 },
  mt4: { marginTop: 4 },
  mt8: { marginTop: 8 },
  mt16: { marginTop: 16 },
  mt24: { marginTop: 24 },
  table: { display: "flex", width: "100%" },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#010000",
    paddingBottom: 6,
    marginBottom: 4,
    marginTop: 16,
  },
  tableRow: { flexDirection: "row", paddingVertical: 4 },
  colDescription: { flex: 3, textAlign: "left" },
  colQty: { flex: 0.3, textAlign: "right", marginRight: 16 },
  colUnit: { flex: 0.7, textAlign: "left", marginLeft: 16 },
  colUnitPrice: { flex: 1.2, textAlign: "right" },
  colTax: { flex: 0.8, textAlign: "right" },
  colAmount: { flex: 1.3, textAlign: "right" },
  dueAmountBox: {
    backgroundColor: "#f9fafb",
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginVertical: 24,
  },
  totalsSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  borderTop: { borderTopWidth: 0.5, borderTopColor: "#e5e7eb" },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 30,
    right: 30,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: "#e5e7eb",
  },
  vatTableHeader: { flexDirection: "row", marginBottom: 4 },
  vatTableRow: { flexDirection: "row", paddingVertical: 2 },
  vatColLabel: { flex: 3, paddingRight: 6 },
  vatColValue: { flex: 1.3, textAlign: "right" },
} as const satisfies Styles);

const StripeInvoicePdfTemplateForServer = ({
  invoiceData,
  qrCodeDataUrl,
}: {
  invoiceData: InvoiceData;
  qrCodeDataUrl: string;
}) => {
  const language = invoiceData.language;
  const invoiceNumberValue = invoiceData?.invoiceNumberObject?.value;

  const formattedInvoiceTotal = formatCurrency({
    amount: invoiceData?.total,
    currency: invoiceData.currency,
    language,
  });

  const currencyCode =
    invoiceData.currency === "USD" && language === "en" ? " USD" : "";
  const formattedInvoiceTotalWithCurrency = `${formattedInvoiceTotal}${currencyCode}`;

  return (
    <Document title={`Invoice ${invoiceNumberValue}`}>
      <Page size="LETTER" style={STRIPE_STYLES_SERVER.page}>
        <View style={STRIPE_STYLES_SERVER.headerBar} />
        <View style={STRIPE_STYLES_SERVER.content}>
          <StripeInvoiceHeader
            invoiceData={invoiceData}
            styles={STRIPE_STYLES_SERVER}
          />
          <StripeInvoiceInfo
            invoiceData={invoiceData}
            styles={STRIPE_STYLES_SERVER}
          />
          <StripeSellerBuyerInfo
            invoiceData={invoiceData}
            styles={STRIPE_STYLES_SERVER}
          />
          <View style={{ marginBottom: -16 }}>
            <StripeDueAmount
              invoiceData={invoiceData}
              formattedInvoiceTotal={formattedInvoiceTotalWithCurrency}
              styles={STRIPE_STYLES_SERVER}
            />
          </View>
          <StripeItemsTable
            invoiceData={invoiceData}
            styles={STRIPE_STYLES_SERVER}
          />
          <StripeVatSummaryTableTotals
            invoiceData={invoiceData}
            formattedInvoiceTotal={formattedInvoiceTotalWithCurrency}
            styles={STRIPE_STYLES_SERVER}
          />
          {invoiceData.notesFieldIsVisible && invoiceData.notes && (
            <View
              style={[STRIPE_STYLES_SERVER.mt24]}
              wrap={false}
              minPresenceAhead={50}
            >
              <Text style={[STRIPE_STYLES_SERVER.fontSize10]}>
                {invoiceData.notes}
              </Text>
            </View>
          )}
          {invoiceData.qrCodeIsVisible && qrCodeDataUrl ? (
            <InvoiceQRCode
              qrCodeDataUrl={qrCodeDataUrl}
              description={invoiceData.qrCodeDescription}
            />
          ) : null}
        </View>
        <StripeFooter
          invoiceData={invoiceData}
          formattedInvoiceTotal={formattedInvoiceTotalWithCurrency}
          styles={STRIPE_STYLES_SERVER}
        />
      </Page>
    </Document>
  );
};

/*
 * dayjs.locale() is process-global. Renders are serialised and the previous
 * locale restored afterwards, so one invoice's language never leaks into
 * another render or into other server code.
 */
let renderQueue: Promise<unknown> = Promise.resolve();

export function renderInvoicePdf(invoiceData: InvoiceData): Promise<Buffer> {
  const render = async () => {
    const qrCodeDataUrl =
      invoiceData.qrCodeIsVisible && invoiceData.qrCodeData
        ? await generateQrCodeDataUrl(invoiceData.qrCodeData)
        : "";

    const template =
      invoiceData.template === "stripe" ? (
        <StripeInvoicePdfTemplateForServer
          invoiceData={invoiceData}
          qrCodeDataUrl={qrCodeDataUrl}
        />
      ) : (
        <DefaultInvoicePdfForServer
          invoiceData={invoiceData}
          qrCodeDataUrl={qrCodeDataUrl}
        />
      );

    const previousLocale = dayjs.locale();
    dayjs.locale(invoiceData.language);
    try {
      return await renderToBuffer(template);
    } finally {
      dayjs.locale(previousLocale);
    }
  };

  const result = renderQueue.then(render, render);
  renderQueue = result.catch(() => undefined);
  return result;
}
