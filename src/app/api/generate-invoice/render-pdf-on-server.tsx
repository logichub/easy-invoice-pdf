import { PDF_DEFAULT_TEMPLATE_STYLES } from "@/app/(app)/components/invoice-templates/invoice-pdf-default-template";
import { InvoiceBody } from "@/app/(app)/components/invoice-templates/invoice-pdf-default-template/invoice-body";
import { StripeDueAmount } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-due-amount";
import { StripeFooter } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-footer";
import { StripeInvoiceHeader } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-invoice-header";
import { StripeInvoiceInfo } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-invoice-info";
import { StripeItemsTable } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-items-table";
import { StripeSellerBuyerInfo } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-seller-buyer-info";
import { StripeVatSummaryTableTotals } from "@/app/(app)/components/invoice-templates/invoice-pdf-stripe-template/stripe-totals";
import { formatCurrency } from "@/app/(app)/utils/format-currency";
import { INVOICE_PDF_TRANSLATIONS } from "@/app/(app)/pdf-i18n-translations/pdf-translations";
import {
  INVOICE_DEFAULT_NUMBER_VALUE,
  LAST_DAY_OF_MONTH,
  PAYMENT_DUE,
  TODAY,
} from "@/app/constants";
import { type InvoiceData, type SupportedLanguages } from "@/app/schema";
import { INVOICE_PDF_FONTS } from "@/config";
import { env } from "@/env";

// IMPORTANT: we use @react-pdf/renderer directly here, because we need to render the PDF on the server, not the client
// eslint-disable-next-line no-restricted-imports
import { Document, Font, Page, StyleSheet, View, Text } from "@react-pdf/renderer";

// Open sans seems to be working fine with EN and PL
const fontFamily = "Open Sans";

// we need to duplicate font registration from /invoice-pdf-template/index.tsx due to some technical limitations, otherwise fonts are not applied in the PDF
Font.register({
  family: fontFamily,
  fonts: [
    {
      src: INVOICE_PDF_FONTS.DEFAULT_TEMPLATE.OPEN_SANS_REGULAR,
    },
    {
      src: INVOICE_PDF_FONTS.DEFAULT_TEMPLATE.OPEN_SANS_700,
      fontWeight: 700,
    },
  ],
});

/**
 * This component is used to render the invoice PDF template on the backend
 *
 * It is used to generate the PDF file for the invoice and is DUPLICATED from the frontend component (/invoice-pdf-template/index.tsx), due to technical limitations.
 */
export const InvoicePdfTemplateToRenderOnBackend = ({
  invoiceData,
}: {
  invoiceData: InvoiceData;
}) => {
  const invoiceNumberLabel = invoiceData?.invoiceNumberObject?.label;

  const invoiceNumberValue = invoiceData?.invoiceNumberObject?.value;

  const invoiceNumber = `${invoiceNumberLabel} ${invoiceNumberValue}`;
  const invoiceDocTitle = `${invoiceNumber} | Created with https://easyinvoicepdf.com`;

  return (
    <Document title={invoiceDocTitle}>
      <Page size="A4" style={PDF_DEFAULT_TEMPLATE_STYLES.page}>
        <InvoiceBody
          invoiceData={invoiceData}
          styles={PDF_DEFAULT_TEMPLATE_STYLES}
          shouldLocaliseDates={false}
        />
      </Page>
    </Document>
  );
};

Font.register({
  family: "Inter",
  fonts: [
    { src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_REGULAR, fontWeight: 400, fontStyle: "normal" },
    { src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_MEDIUM, fontWeight: 500, fontStyle: "normal" },
    { src: INVOICE_PDF_FONTS.STRIPE_TEMPLATE.INTER_SEMIBOLD, fontWeight: 600, fontStyle: "normal" },
  ],
});

// Defined here using the SERVER-side StyleSheet so the server renderer's font/style
// registry is consistent. Importing STRIPE_TEMPLATE_STYLES from the "use client"
// index.tsx would invoke the browser-side Font.register, creating a separate registry
// that the server renderer cannot see.
const STRIPE_STYLES_SERVER = StyleSheet.create({
  page: { backgroundColor: "#FFFFFF", padding: 0, fontFamily: "Inter", fontWeight: 400, paddingBottom: 30 },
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
  spaceBetween: { display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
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
  tableHeader: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#010000", paddingBottom: 6, marginBottom: 4, marginTop: 16 },
  tableRow: { flexDirection: "row", paddingVertical: 4 },
  colDescription: { flex: 3, textAlign: "left" },
  colQty: { flex: 0.3, textAlign: "right", marginRight: 16 },
  colUnit: { flex: 0.7, textAlign: "left", marginLeft: 16 },
  colUnitPrice: { flex: 1.2, textAlign: "right" },
  colTax: { flex: 0.8, textAlign: "right" },
  colAmount: { flex: 1.3, textAlign: "right" },
  dueAmountBox: { backgroundColor: "#f9fafb", padding: 16, borderRadius: 8, borderWidth: 1, borderColor: "#e5e7eb", marginVertical: 24 },
  totalsSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: "#e5e7eb" },
  borderTop: { borderTopWidth: 0.5, borderTopColor: "#e5e7eb" },
  footer: { position: "absolute", bottom: 20, left: 30, right: 30, paddingTop: 8, borderTopWidth: 0.5, borderTopColor: "#e5e7eb" },
  vatTableHeader: { flexDirection: "row", marginBottom: 4 },
  vatTableRow: { flexDirection: "row", paddingVertical: 2 },
  vatColLabel: { flex: 3, paddingRight: 6 },
  vatColValue: { flex: 1.3, textAlign: "right" },
});

export const StripeInvoicePdfTemplateForServer = ({
  invoiceData,
}: {
  invoiceData: InvoiceData;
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
          <StripeInvoiceHeader invoiceData={invoiceData} styles={STRIPE_STYLES_SERVER} />
          <StripeInvoiceInfo invoiceData={invoiceData} styles={STRIPE_STYLES_SERVER} />
          <StripeSellerBuyerInfo invoiceData={invoiceData} styles={STRIPE_STYLES_SERVER} />
          <View style={{ marginBottom: -16 }}>
            <StripeDueAmount
              invoiceData={invoiceData}
              formattedInvoiceTotal={formattedInvoiceTotalWithCurrency}
              styles={STRIPE_STYLES_SERVER}
            />
          </View>
          <StripeItemsTable invoiceData={invoiceData} styles={STRIPE_STYLES_SERVER} />
          <StripeVatSummaryTableTotals
            invoiceData={invoiceData}
            formattedInvoiceTotal={formattedInvoiceTotalWithCurrency}
            styles={STRIPE_STYLES_SERVER}
          />
          {invoiceData.notesFieldIsVisible && invoiceData.notes && (
            <View style={[STRIPE_STYLES_SERVER.mt24]} wrap={false}>
              <Text style={[STRIPE_STYLES_SERVER.fontSize10]}>
                {invoiceData.notes}
              </Text>
            </View>
          )}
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

const translateInvoiceNumberLabel = ({
  language,
}: {
  language: SupportedLanguages;
}) => {
  const invoiceNumberLabel = `${INVOICE_PDF_TRANSLATIONS[language].invoiceNumber}:`;

  return invoiceNumberLabel;
};

const INVOICE_NET_PRICE = Number(env.INVOICE_NET_PRICE) || 0;

export const ENGLISH_INVOICE_REAL_DATA = {
  language: "en",
  dateFormat: "YYYY-MM-DD",
  currency: "EUR",

  invoiceNumberObject: {
    label: "Invoice No. of:",
    value: INVOICE_DEFAULT_NUMBER_VALUE,
  },

  dateOfIssue: TODAY,
  dateOfService: LAST_DAY_OF_MONTH,
  paymentDue: PAYMENT_DUE,

  invoiceType: "Reverse Charge",
  invoiceTypeFieldIsVisible: true,
  seller: {
    name: env.SELLER_NAME,
    address: env.SELLER_ADDRESS,

    vatNo: env.SELLER_VAT_NO,
    vatNoLabelText: "VAT no",
    vatNoFieldIsVisible: true,

    email: env.SELLER_EMAIL,
    emailFieldIsVisible: true,
    accountNumber: env.SELLER_ACCOUNT_NUMBER,
    accountNumberFieldIsVisible: true,

    swiftBic: env.SELLER_SWIFT_BIC,
    swiftBicFieldIsVisible: true,

    notesFieldIsVisible: true,
  },
  buyer: {
    name: env.BUYER_NAME,
    address: env.BUYER_ADDRESS,

    vatNo: env.BUYER_VAT_NO,
    vatNoLabelText: "VAT no",
    vatNoFieldIsVisible: true,

    email: env.BUYER_EMAIL,
    emailFieldIsVisible: true,
    notesFieldIsVisible: true,
  },
  items: [
    {
      invoiceItemNumberIsVisible: true,
      name: "Software Development",
      nameFieldIsVisible: true,
      typeOfGTU: "",
      typeOfGTUFieldIsVisible: false,
      amount: 1,
      amountFieldIsVisible: true,
      unit: "service",
      unitFieldIsVisible: true,
      netPrice: INVOICE_NET_PRICE,
      netPriceFieldIsVisible: true,
      vat: "NP",
      vatFieldIsVisible: true,
      netAmount: INVOICE_NET_PRICE,
      netAmountFieldIsVisible: true,
      vatAmount: 0,
      vatAmountFieldIsVisible: true,
      preTaxAmount: INVOICE_NET_PRICE,
      preTaxAmountFieldIsVisible: true,
    },
  ],
  total: INVOICE_NET_PRICE,
  vatTableSummaryIsVisible: true,
  paymentMethod: "wire transfer",
  paymentMethodFieldIsVisible: true,

  notes: "Reverse charge",
  notesFieldIsVisible: true,

  qrCodeData: "",
  qrCodeDescription: "",
  qrCodeIsVisible: true,

  personAuthorizedToReceiveName: "",
  personAuthorizedToReceiveFieldIsVisible: true,
  personAuthorizedToIssueName: "",
  personAuthorizedToIssueFieldIsVisible: true,

  template: "default",
  taxLabelText: "VAT",
} as const satisfies InvoiceData;

export const POLISH_INVOICE_REAL_DATA = {
  ...ENGLISH_INVOICE_REAL_DATA,
  language: "pl",
  invoiceNumberObject: {
    label: translateInvoiceNumberLabel({ language: "pl" }),
    value: INVOICE_DEFAULT_NUMBER_VALUE,
  },
  buyer: {
    ...ENGLISH_INVOICE_REAL_DATA.buyer,
    vatNoLabelText: "NIP", // on polish invoices, we use "NIP" instead of "VAT"
  },
  seller: {
    ...ENGLISH_INVOICE_REAL_DATA.seller,
    vatNoLabelText: "NIP", // on polish invoices, we use "NIP" instead of "VAT"
  },
} as const satisfies InvoiceData;
