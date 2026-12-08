import { invoiceSchema } from "@/app/schema";
import { env } from "@/env";
import { escapeHtml } from "@/lib/escape-html";
import { rejectUnlessLocalDevServer } from "@/lib/local-dev-only";
import { resend } from "@/lib/resend";
import {
  InvoicePdfTemplateToRenderOnBackend,
  StripeInvoicePdfTemplateForServer,
} from "@/app/api/generate-invoice/render-pdf-on-server";

// eslint-disable-next-line no-restricted-imports
import { renderToBuffer } from "@react-pdf/renderer";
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
  // Sends email from the user's Resend domain to any address: local dev only.
  const notAllowed = rejectUnlessLocalDevServer();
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

    const template =
      validatedData.template === "stripe" ? (
        <StripeInvoicePdfTemplateForServer invoiceData={validatedData} />
      ) : (
        <InvoicePdfTemplateToRenderOnBackend invoiceData={validatedData} />
      );

    const pdfBuffer = await renderToBuffer(template);

    const invoiceNumber =
      validatedData.invoiceNumberObject?.value ?? dayjs().format("MM-YYYY");
    const formattedNumber = invoiceNumber.replace(/\//g, "-");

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

    await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to,
      subject: `Invoice ${invoiceNumber}`,
      html: `<p>Hello,</p>
<p>Please find invoice <strong>${escapeHtml(invoiceNumber)}</strong> attached.</p>
<p>Have a nice day!</p>
<p>Best regards,<br/>${escapeHtml(validatedData.seller.name)}</p>`,
      attachments: [attachment],
    });

    return NextResponse.json({ message: "Invoice sent successfully" });
  } catch (error) {
    console.error("[send-invoice-email] Error:", error);

    return NextResponse.json(
      { error: "Failed to send invoice email" },
      { status: 500 },
    );
  }
}
