import { INVOICE_DEFAULT_NUMBER_VALUE } from "@/app/constants";
import { invoiceSchema } from "@/app/schema";
import {
  createOrFindInvoiceFolder,
  initializeGoogleDrive,
  uploadFile,
} from "@/lib/google-drive";
import { resend } from "@/lib/resend";
import { sendTelegramMessage } from "@/lib/telegram";

// eslint-disable-next-line no-restricted-imports
import { renderToBuffer } from "@react-pdf/renderer";
import dayjs from "dayjs";
import { compressToEncodedURIComponent } from "lz-string";
import { NextResponse, type NextRequest } from "next/server";
import type { Attachment } from "resend";

import {
  ENGLISH_INVOICE_REAL_DATA,
  InvoicePdfTemplateToRenderOnBackend,
} from "./render-pdf-on-server";

import { env } from "@/env";
import { ipLimiter } from "@/lib/rate-limit";
import { compressInvoiceData } from "@/utils/url-compression";

export const dynamic = "force-dynamic";

// serverless function can run for max 30 seconds
export const maxDuration = 30; // Set to 30 seconds

export async function GET(req: NextRequest) {
  try {
    // Check if the request is authorized
    if (req.headers.get("Authorization") !== `Bearer ${env.AUTH_TOKEN}`) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    // Rate limiting
    const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";

    const rateLimitResult = await ipLimiter.limit(ip);

    if (!rateLimitResult.success) {
      console.log(`Rate limit exceeded for IP: ${ip}`);

      return new NextResponse(
        JSON.stringify({
          error: "Too many requests.",
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    // only send email if the query parameter "sendEmail" is not "false" (for backwards compatibility), we want to send email by default, but allow to disable it for testing purposes
    const shouldSendEmail =
      req.nextUrl.searchParams.get("sendEmail") !== "false";

    const invoicePdfBuffer = await renderToBuffer(
      <InvoicePdfTemplateToRenderOnBackend
        invoiceData={ENGLISH_INVOICE_REAL_DATA}
      />,
    ).catch((err) => {
      console.error(
        "\n\n_________________________[generate-invoice] Error during `renderToBuffer`:",
        err,
      );

      throw err;
    });

    // // Replace all slashes with dashes (e.g. 01/2025 -> 01-2025)
    const formattedInvoiceNumber = INVOICE_DEFAULT_NUMBER_VALUE
      ? INVOICE_DEFAULT_NUMBER_VALUE?.replace(/\//g, "-")
      : dayjs().format("MM-YYYY"); // Fallback to current month and year if no invoice number

    const ATTACHMENTS = [
      {
        filename: `invoice-${formattedInvoiceNumber}.pdf`,
        content: invoicePdfBuffer,
        contentType: "application/pdf",
      },
    ] satisfies Attachment[];

    if (!ATTACHMENTS.length) {
      return NextResponse.json(
        { error: "[generate-invoice] No attachments found" },
        { status: 400 },
      );
    }

    const newInvoiceDataValidated = invoiceSchema.parse(
      ENGLISH_INVOICE_REAL_DATA,
    );

    // Compress JSON keys before stringifying to reduce URL size
    const compressedKeys = compressInvoiceData(newInvoiceDataValidated);
    const compressedJson = JSON.stringify(compressedKeys);

    const compressedData = compressToEncodedURIComponent(compressedJson);

    const invoiceUrl = `https://easyinvoicepdf.com/?template=${newInvoiceDataValidated.template}&data=${compressedData}`;

    const monthAndYear = dayjs().format("MMMM YYYY");

    // *___________UPLOAD INVOICES TO GOOGLE DRIVE (OPTIONAL)___________*

    let folderToUploadInvoices: { id: string; webViewLink?: string } | null =
      null;
    let googleDriveFolderPath: string | null = null;

    if (
      env.GOOGLE_DRIVE_CLIENT_EMAIL &&
      env.GOOGLE_DRIVE_PRIVATE_KEY &&
      env.GOOGLE_DRIVE_PARENT_FOLDER_ID
    ) {
      const googleDrive = await initializeGoogleDrive();

      const currentMonth = dayjs().format("MM");
      const currentYear = dayjs().format("YYYY");

      const result = await createOrFindInvoiceFolder({
        googleDrive,
        parentFolderId: env.GOOGLE_DRIVE_PARENT_FOLDER_ID,
        month: currentMonth,
        year: currentYear,
      });

      folderToUploadInvoices = result.folderToUploadInvoices;
      googleDriveFolderPath = result.googleDriveFolderPath;

      const uploadPromises = ATTACHMENTS.map((attachment) =>
        uploadFile({
          googleDrive,
          fileName: attachment.filename,
          fileContent: Buffer.from(attachment.content),
          folderId: folderToUploadInvoices!.id,
        }),
      );

      const uploadResults = await Promise.allSettled(uploadPromises);
      const failedUploads = uploadResults.filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );

      if (failedUploads.length > 0) {
        console.error(
          "[generate-invoice] Some files failed to upload to Google Drive:",
          failedUploads,
        );

        return NextResponse.json(
          {
            error:
              "[generate-invoice] Failed to upload invoices to Google Drive",
          },
          { status: 500 },
        );
      }
    }

    const companyEmailLink =
      `https://outlook.office.com/mail/deeplink/compose` +
      `?to=${encodeURIComponent(env.INVOICE_EMAIL_COMPANY_TO)}` +
      `&subject=${encodeURIComponent(`Invoice for ${monthAndYear}`)}` +
      `&body=${encodeURIComponent(`Hello,\nThe invoice for ${monthAndYear} is in the attachment.\n\nHave a nice day.`)}`;

    // we only need the value of the invoice number e.g. 1/05.2025
    const invoiceNumberValue =
      ENGLISH_INVOICE_REAL_DATA?.invoiceNumberObject?.value;

    // *___________SEND NOTIFICATIONS___________*

    // Send notifications in parallel
    const notifications: Promise<unknown>[] = [];

    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      const driveInfo = folderToUploadInvoices
        ? `[View in Google Drive](${folderToUploadInvoices.webViewLink}) path: *${googleDriveFolderPath}*\n\n`
        : "";

      notifications.push(
        sendTelegramMessage({
          message: `📝 *Invoices for ${monthAndYear}*

Invoice No. of: *${invoiceNumberValue}*
Date: *${dayjs().format("MMMM D, YYYY")}*

The generated invoices are included in the attachments. Please check them carefully.

[View invoice online](${invoiceUrl})
${driveInfo}*Don't forget to* [send email to company](${companyEmailLink})

Have a nice day!

Best regards,
EasyInvoicePDF.com`,
          files: ATTACHMENTS.map((attachment) => ({
            filename: attachment.filename,
            buffer: Buffer.from(attachment.content),
          })),
        }),
      );
    }

    if (shouldSendEmail) {
      const driveInfoHtml = folderToUploadInvoices
        ? `<a href="${folderToUploadInvoices.webViewLink}">View in Google Drive</a> path: <b>${googleDriveFolderPath}</b><br/><br/>`
        : "";

      notifications.push(
        resend.emails.send({
          from: env.RESEND_FROM_EMAIL,
          to: env.INVOICE_EMAIL_RECIPIENT,
          subject: `📝 Invoices for ${monthAndYear}`,
          html: `<p>Hello,</p>
    <span>Invoice No. of: <b>${invoiceNumberValue}</b><br/>
    Date: <b>${dayjs().format("MMMM D, YYYY")}</b>
    <br/>
    <br/>

    The generated invoices are included in the attachments. Please check them carefully.
    <br/>
    <br/>

    <a href="${invoiceUrl}">View invoice online</a><br/>
    ${driveInfoHtml}
    <b>Important:</b> <a href="${companyEmailLink}"><b>Send these invoices via email to the company</b></a> for processing and payment
    <br/>
    <br/>

    Have a nice day!<br/><br/>
    Best regards,<br/>EasyInvoicePDF.com</span>`,
          attachments: ATTACHMENTS,
        }),
      );
    }

    const notificationResults = await Promise.allSettled(notifications);

    const failedNotifications = notificationResults.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );

    if (failedNotifications.length > 0) {
      const errorMessage = `Some notifications failed to send:\n${JSON.stringify(
        failedNotifications,
        null,
        2,
      )}`;

      console.error("[generate-invoice] Error in route:", errorMessage);

      // Send error to Telegram
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
        try {
          await sendTelegramMessage({
            message: `🚨 Error in generate-invoice API route\n\n${errorMessage}`,
          });
        } catch (telegramError) {
          console.error(
            "Failed to send error notification to Telegram:",
            telegramError,
          );
        }
      }

      throw new Error("[generate-invoice] Failed to send notifications", {
        cause: errorMessage,
      });
    }

    return NextResponse.json(
      { message: "Invoice sent successfully" },
      { status: 200 },
    );
  } catch (error) {
    console.error("[generate-invoice] Error in route:", error);

    return NextResponse.json(
      { error: "[generate-invoice] Failed to generate and send invoice" },
      { status: 500 },
    );
  }
}
