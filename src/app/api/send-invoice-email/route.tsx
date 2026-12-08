import { invoiceSchema } from "@/app/schema";
import { env } from "@/env";
import { escapeHtml } from "@/lib/escape-html";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";
import { resend } from "@/lib/resend";
import { renderInvoicePdf } from "./render-invoice-pdf";

import dayjs from "dayjs";
import { NextResponse, type NextRequest } from "next/server";
import type { Attachment } from "resend";
import { z } from "zod";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const requestBodySchema = z.object({
  invoiceData: invoiceSchema,
  recipientEmail: z.string().trim().email().optional().or(z.literal("")),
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
        { error: "Invalid invoice data or recipient email" },
        { status: 400 },
      );
    }

    const { invoiceData: validatedData, recipientEmail } = parsedBody.data;

    const pdfBuffer = await renderInvoicePdf(validatedData);

    const invoiceNumber =
      validatedData.invoiceNumberObject?.value ?? dayjs().format("MM-YYYY");
    // Keep the attachment name to safe characters (e.g. 01/2025 -> 01-2025)
    const formattedNumber = invoiceNumber.replace(/[^\w.-]+/g, "-");

    const attachment: Attachment = {
      filename: `invoice-${formattedNumber}.pdf`,
      content: pdfBuffer,
      contentType: "application/pdf",
    };

    const to =
      recipientEmail ||
      validatedData.buyer.email ||
      env.INVOICE_EMAIL_RECIPIENT;

    if (!to) {
      return NextResponse.json(
        { error: "No recipient email address provided" },
        { status: 400 },
      );
    }

    // Resend does not throw on API/network errors; it resolves with { error }.
    const { error: resendError } = await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to,
      subject: `Invoice ${invoiceNumber}`,
      html: `<p>Hello,</p>
<p>Please find invoice <strong>${escapeHtml(invoiceNumber)}</strong> attached.</p>
<p>Have a nice day!</p>
<p>Best regards,<br/>${escapeHtml(validatedData.seller.name)}</p>`,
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
