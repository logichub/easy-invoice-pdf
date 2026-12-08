import { env } from "@/env";

interface SendMessageOptions {
  message: string;
  files?: Array<{
    filename: string;
    buffer: Buffer;
  }>;
}

export async function sendTelegramMessage({
  message,
  files,
}: SendMessageOptions) {
  const botToken = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;

  // These are optional in env.ts; callers should only reach here when they are set.
  if (!botToken || !chatId) {
    throw new Error(
      "[telegram] TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must be set",
    );
  }

  try {
    // Send text message
    const textResponse = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          parse_mode: "Markdown",
        }),
        cache: "no-store",
      },
    );

    if (!textResponse.ok) {
      throw new Error(
        `Failed to send Telegram message: ${textResponse.statusText}`,
      );
    }

    // Send files if any
    if (files?.length) {
      for (const file of files) {
        const formData = new FormData();
        formData.append("chat_id", chatId);
        formData.append(
          "document",
          new Blob([file.buffer as unknown as BlobPart]),
          file.filename,
        );

        const fileResponse = await fetch(
          `https://api.telegram.org/bot${botToken}/sendDocument`,
          {
            method: "POST",
            headers: {
              "Cache-Control": "no-cache, no-store, must-revalidate",
              Pragma: "no-cache",
              Expires: "0",
            },
            body: formData,
            cache: "no-store",
          },
        );

        if (!fileResponse.ok) {
          throw new Error(
            `Failed to send file ${file.filename}: ${fileResponse.statusText}`,
          );
        }
      }
    }

    return { success: true };
  } catch (error) {
    console.error("Error sending Telegram message:", error);
    throw error;
  }
}
