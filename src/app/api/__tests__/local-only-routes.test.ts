/**
 * Security regression tests for the local-only API routes.
 *
 * Intended rule: when process.env.NODE_ENV !== "development" these handlers
 * must respond 404 and must have no side effects (no email sent, no history
 * file read or written).
 *
 * All side effects are mocked: fs/promises is an in-memory store (the real
 * data/invoice-history.json is never touched), Resend and the PDF renderer
 * are stubbed, and @/env is replaced with fake values.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import React from "react";

// vitest.config.ts has no JSX setting and tsconfig uses "jsx": "preserve", so
// Vite compiles route.tsx with the classic transform (React.createElement).
// Next.js injects React automatically; here we provide it as a global.
(globalThis as unknown as { React: typeof React }).React = React;

// ---------------------------------------------------------------------------
// Mocks (hoisted above the route imports)
// ---------------------------------------------------------------------------

const { memFs, fsMock, sendMock } = vi.hoisted(() => {
  const memFs = new Map<string, string>();

  const enoent = (path: string) =>
    Object.assign(new Error(`ENOENT: no such file, open '${path}'`), {
      code: "ENOENT",
    });

  const fsMock = {
    readFile: vi.fn(async (path: unknown) => {
      const key = String(path);
      const content = memFs.get(key);
      if (content === undefined) throw enoent(key);
      return content;
    }),
    writeFile: vi.fn(async (path: unknown, data: unknown) => {
      memFs.set(String(path), String(data));
    }),
    mkdir: vi.fn(async () => undefined),
  };

  const sendMock = vi.fn(async () => ({
    data: { id: "email_123" },
    error: null,
  }));

  return { memFs, fsMock, sendMock };
});

vi.mock("fs/promises", () => ({ default: fsMock, ...fsMock }));

vi.mock("@/env", () => ({
  env: {
    RESEND_API_KEY: "re_test_key",
    RESEND_FROM_EMAIL: "sender@example.com",
    INVOICE_EMAIL_RECIPIENT: "fallback@example.com",
    NEXT_PUBLIC_SENTRY_DSN: "",
  },
}));

vi.mock("@/lib/resend", () => ({
  resend: { emails: { send: sendMock } },
}));

// PDF rendering (fonts, templates, QR) is not under test here: stub it out
vi.mock("@/app/api/send-invoice-email/render-invoice-pdf", () => ({
  renderInvoicePdf: vi.fn(async () => Buffer.from("%PDF-1.4 test")),
}));

// ---------------------------------------------------------------------------
// Imports under test (after mocks)
// ---------------------------------------------------------------------------

import { join } from "path";
import { invoiceSchema, type InvoiceData } from "@/app/schema";
import { INITIAL_INVOICE_DATA } from "@/app/constants";
import { POST as sendInvoiceEmailPOST } from "@/app/api/send-invoice-email/route";
import {
  GET as historyGET,
  POST as historyPOST,
} from "@/app/api/invoice-history/route";
import { DELETE as historyDELETE } from "@/app/api/invoice-history/[id]/route";

// Same path the routes compute; only used as a key into the in-memory store.
const HISTORY_FILE = join(process.cwd(), "data", "invoice-history.json");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeInvoice(overrides: Partial<InvoiceData> = {}): InvoiceData {
  const base = structuredClone(INITIAL_INVOICE_DATA) as unknown as InvoiceData;
  return { ...base, ...overrides };
}

function makeRecord(id: string) {
  return {
    id,
    savedAt: "2026-12-01T10:00:00.000Z",
    label: `Invoice ${id}`,
    invoiceData: makeInvoice(),
  };
}

function seedHistory(records: unknown[]) {
  memFs.set(HISTORY_FILE, JSON.stringify(records, null, 2));
}

function jsonRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function sendEmailRequest(invoiceData: InvoiceData, recipientEmail?: string) {
  return jsonRequest("http://localhost/api/send-invoice-email", "POST", {
    invoiceData,
    recipientEmail: recipientEmail ?? "victim@example.com",
  });
}

beforeEach(() => {
  memFs.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// ---------------------------------------------------------------------------
// Fixture sanity
// ---------------------------------------------------------------------------

describe("fixtures", () => {
  it("INITIAL_INVOICE_DATA-based payload passes invoiceSchema", () => {
    const result = invoiceSchema.safeParse(makeInvoice());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Controls: development mode keeps working (should pass before and after fix)
// ---------------------------------------------------------------------------

describe("development mode (controls)", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it("POST /api/send-invoice-email returns 200 and calls Resend once", async () => {
    const res = await sendInvoiceEmailPOST(sendEmailRequest(makeInvoice()));

    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("GET /api/invoice-history returns 200", async () => {
    seedHistory([makeRecord("rec-1")]);

    const res = await historyGET(
      new NextRequest("http://localhost:3000/api/invoice-history"),
    );

    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Bugs 1-4: production mode must 404 with no side effects
// ---------------------------------------------------------------------------

describe("production mode: local-only routes are disabled", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
  });

  it("[bug 1] POST /api/send-invoice-email returns 404 and does not send email", async () => {
    const res = await sendInvoiceEmailPOST(sendEmailRequest(makeInvoice()));

    expect(res.status).toBe(404);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("[bug 2] GET /api/invoice-history returns 404 and does not read the history file", async () => {
    seedHistory([makeRecord("rec-1")]);

    const res = await historyGET(
      new NextRequest("http://localhost:3000/api/invoice-history"),
    );

    expect(res.status).toBe(404);
    expect(fsMock.readFile).not.toHaveBeenCalled();
  });

  it("[bug 3] POST /api/invoice-history returns 404 and writes nothing", async () => {
    const req = jsonRequest(
      "http://localhost/api/invoice-history",
      "POST",
      makeRecord("rec-new"),
    );

    const res = await historyPOST(req);

    expect(res.status).toBe(404);
    expect(fsMock.writeFile).not.toHaveBeenCalled();
    expect(fsMock.mkdir).not.toHaveBeenCalled();
    expect(memFs.has(HISTORY_FILE)).toBe(false);
  });

  it("[bug 4] DELETE /api/invoice-history/[id] returns 404 and writes nothing", async () => {
    seedHistory([makeRecord("rec-1"), makeRecord("rec-2")]);
    const before = memFs.get(HISTORY_FILE);

    const req = jsonRequest(
      "http://localhost/api/invoice-history/rec-1",
      "DELETE",
    );
    const res = await historyDELETE(req, { params: { id: "rec-1" } });

    expect(res.status).toBe(404);
    expect(fsMock.writeFile).not.toHaveBeenCalled();
    expect(memFs.get(HISTORY_FILE)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// Bug 5: HTML injection into the email body
// ---------------------------------------------------------------------------

describe("development mode: email HTML escaping", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it("[bug 5] escapes seller.name and invoice number in the email html", async () => {
    const base = makeInvoice();
    const invoice = makeInvoice({
      seller: { ...base.seller, name: "<img src=x onerror=alert(1)>" },
      invoiceNumberObject: {
        ...base.invoiceNumberObject!,
        value: "<b>INV-1</b>",
      },
    });
    // Make sure the malicious values survive schema validation, so a failure
    // below is about escaping and not a 400.
    expect(invoiceSchema.safeParse(invoice).success).toBe(true);

    const res = await sendInvoiceEmailPOST(sendEmailRequest(invoice));
    expect(res.status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const payload = (sendMock.mock.calls[0] as unknown[])[0] as {
      html: string;
    };
    const html = payload.html;

    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>INV-1</b>");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;b&gt;");
  });
});
