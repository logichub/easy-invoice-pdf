import dayjs from "dayjs";
import { NextResponse, type NextRequest } from "next/server";
import type { Attachment } from "resend";
import * as z from "zod";

import { invoiceSchema } from "@/app/schema";
import { env } from "@/env";
import { escapeHtml } from "@/lib/escape-html";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";
import { resend } from "@/lib/resend";

/**
 * LogicHub: email the current invoice from the user's own Resend domain.
 *
 * The browser sends the PDF it already rendered for the preview and download
 * (base64), so the emailed file is byte-for-byte what the user sees. The
 * invoice data is still validated: it supplies the subject, the attachment
 * name, the sender's name in the body and the buyer's email.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Resend accepts attachments up to 40 MB; an invoice PDF is far smaller. */
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const requestBodySchema = z.object({
  invoiceData: invoiceSchema,
  recipientEmail: z.union([z.email(), z.literal("")]).optional(),
  pdfBase64: z.base64().min(1),
});

export async function POST(req: NextRequest) {
  // Sends email from the user's Resend domain to any address: local only.
  const notAllowed = rejectUnlessLocalDevServer(req);
  if (notAllowed) return notAllowed;

  try {
    const body: unknown = await req.json();
    const parsedBody = requestBodySchema.safeParse(body);

    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Invalid invoice data, recipient email or PDF" },
        { status: 400 },
      );
    }

    const { invoiceData, recipientEmail, pdfBase64 } = parsedBody.data;

    const pdfBuffer = Buffer.from(pdfBase64, "base64");

    if (pdfBuffer.length > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "The invoice PDF is too large to email" },
        { status: 413 },
      );
    }

    if (pdfBuffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return NextResponse.json(
        { error: "The attachment is not a PDF" },
        { status: 400 },
      );
    }

    // No fallback to a configured address: an invoice must only ever go to
    // the address the user typed or the buyer's own email.
    const to = recipientEmail?.trim() || invoiceData.buyer.email?.trim();

    if (!to) {
      return NextResponse.json(
        { error: "Enter a recipient email address" },
        { status: 400 },
      );
    }

    const invoiceNumber =
      invoiceData.invoiceNumberObject?.value ?? dayjs().format("MM-YYYY");
    // Keep the attachment name to safe characters (e.g. 01/2025 -> 01-2025)
    const safeInvoiceNumber = invoiceNumber.replace(/[^\w.-]+/g, "-");

    const attachment: Attachment = {
      filename: `invoice-${safeInvoiceNumber}.pdf`,
      content: pdfBuffer,
      contentType: "application/pdf",
    };

    // Resend does not throw on API/network errors; it resolves with { error }.
    const { error: resendError } = await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to,
      subject: `Invoice ${invoiceNumber}`,
      html: `<p>Hello,</p>
<p>Please find invoice <strong>${escapeHtml(invoiceNumber)}</strong> attached.</p>
<p>Have a nice day!</p>
<p>Best regards,<br/>${escapeHtml(invoiceData.seller.name)}</p>`,
      attachments: [attachment],
    });

    if (resendError) {
      console.error(
        "[send-invoice-email] Resend rejected the email:",
        resendError,
      );

      return NextResponse.json(
        { error: `Email was not sent: ${resendError.message}` },
        { status: 502 },
      );
    }

    return NextResponse.json({ message: "Invoice sent successfully" });
  } catch (error) {
    console.error("[send-invoice-email] Error:", error);

    return NextResponse.json(
      { error: "Failed to send invoice email" },
      { status: 500 },
    );
  }
}
