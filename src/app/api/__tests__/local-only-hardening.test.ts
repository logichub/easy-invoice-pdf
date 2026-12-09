import { NextRequest } from "next/server";
/**
 * Hardening tests for the local-only API routes, all run in development mode
 * (NODE_ENV=development, i.e. `next dev`), which is where these bugs live.
 *
 *  Bug A: Resend API failures ({ data: null, error }) are reported as success.
 *  Bug B: the "local only" guard only checks NODE_ENV, so LAN hosts and
 *         cross-site browser requests reach the routes.
 *  Bug C: the history store can wipe or lose data (corrupt file reset to [],
 *         invalid records dropped, racy non-atomic read-modify-write).
 *
 * All side effects are mocked: fs/promises is an in-memory store (the real
 * data/invoice-history.json is never touched), Resend and the PDF renderer
 * are stubbed, and @/env is replaced with fake values. Mocking approach is
 * copied from local-only-routes.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks (hoisted above the route imports)
// ---------------------------------------------------------------------------

const { memFs, fsMock, sendMock, fsState } = vi.hoisted(() => {
  const memFs = new Map<string, string>();
  // When delayMs > 0, readFile/writeFile/rename yield to the event loop with a
  // real timer, so concurrent read-modify-write cycles interleave.
  const fsState = { delayMs: 0 };

  const pause = async () => {
    if (fsState.delayMs > 0) {
      await new Promise((r) => setTimeout(r, fsState.delayMs));
    }
  };

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- must live inside vi.hoisted (runs before module scope)
  const enoent = (syscall: string, path: string) =>
    Object.assign(
      new Error(`ENOENT: no such file or directory, ${syscall} '${path}'`),
      { code: "ENOENT", errno: -2, syscall, path },
    );

  const fsMock = {
    readFile: vi.fn(async (path: unknown, _opts?: unknown) => {
      const key = String(path);
      await pause();
      const content = memFs.get(key);
      if (content === undefined) throw enoent("open", key);
      return content;
    }),
    writeFile: vi.fn(async (path: unknown, data: unknown, _opts?: unknown) => {
      const key = String(path);
      await pause();
      memFs.set(key, String(data));
    }),
    mkdir: vi.fn(async (_path: unknown, _opts?: unknown) => undefined),
    rename: vi.fn(async (from: unknown, to: unknown) => {
      const src = String(from);
      const dest = String(to);
      await pause();
      const content = memFs.get(src);
      if (content === undefined) throw enoent("rename", src);
      memFs.set(dest, content);
      memFs.delete(src);
    }),
    unlink: vi.fn(async (path: unknown) => {
      const key = String(path);
      if (!memFs.has(key)) throw enoent("unlink", key);
      memFs.delete(key);
    }),
    rm: vi.fn(async (path: unknown, opts?: { force?: boolean }) => {
      const key = String(path);
      if (!memFs.has(key) && !opts?.force) throw enoent("rm", key);
      memFs.delete(key);
    }),
  };

  const sendMock = vi.fn(
    async (
      _payload?: unknown,
    ): Promise<{
      data: { id: string } | null;
      error: { name: string; message: string } | null;
    }> => ({
      data: { id: "email_123" },
      error: null,
    }),
  );

  return { memFs, fsMock, sendMock, fsState };
});

vi.mock("fs/promises", () => ({ default: fsMock, ...fsMock }));
vi.mock("node:fs/promises", () => ({ default: fsMock, ...fsMock }));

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

// ---------------------------------------------------------------------------
// Imports under test (after mocks)
// ---------------------------------------------------------------------------

import { join } from "node:path";

import { DELETE as historyDELETE } from "@/app/api/invoice-history/[id]/route";
import {
  GET as historyGETImpl,
  POST as historyPOST,
} from "@/app/api/invoice-history/route";
import { POST as sendInvoiceEmailPOST } from "@/app/api/send-invoice-email/route";
import { INITIAL_INVOICE_DATA } from "@/app/constants";
import { invoiceSchema, type InvoiceData } from "@/app/schema";

// A tiny but real-looking PDF, base64-encoded, as the browser would send it
const TEST_PDF_BASE64 = Buffer.from("%PDF-1.7\n%test\n%%EOF\n").toString(
  "base64",
);

// After the fix GET takes the request as its first argument; today it takes
// none (and ignores anything passed), so call it through a widened type.
const historyGET = historyGETImpl as unknown as (
  req: NextRequest,
) => Promise<Response>;

// Same path the routes compute; only used as a key into the in-memory store.
const HISTORY_FILE = join(process.cwd(), "data", "invoice-history.json");
const HISTORY_DIR = join(process.cwd(), "data");

// ---------------------------------------------------------------------------
// Fixtures and helpers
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

const INVALID_RECORD = {
  id: "old-1",
  savedAt: "x",
  label: "old",
  invoiceData: { foo: 1 },
};

function seedHistory(records: unknown[]) {
  memFs.set(HISTORY_FILE, JSON.stringify(records, null, 2));
}

function storedHistory(): unknown[] {
  const raw = memFs.get(HISTORY_FILE);
  if (raw === undefined) throw new Error("history file does not exist");
  return JSON.parse(raw) as unknown[];
}

function storedIds(): string[] {
  return storedHistory().map((r) => (r as { id: string }).id);
}

const LOCAL_HOST = "localhost:3000";
const LAN_HOST = "192.168.1.20:3000";

type ReqOpts = {
  host?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** Omit the default application/json Content-Type for bodies. */
  noContentType?: boolean;
};

/** Builds a request whose URL and explicit Host header agree. */
function buildRequest(path: string, opts: ReqOpts = {}) {
  const host = opts.host ?? LOCAL_HOST;
  const headers: Record<string, string> = { host };
  if (opts.body !== undefined && !opts.noContentType) {
    headers["content-type"] = "application/json";
  }
  Object.assign(headers, opts.headers ?? {});
  return new NextRequest(`http://${host}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

function sendEmailBody() {
  return {
    invoiceData: makeInvoice(),
    recipientEmail: "victim@example.com",
    pdfBase64: TEST_PDF_BASE64,
  };
}

// One entry per handler: how to call it, what success looks like, and how to
// check that a rejected request had no side effects.
type HandlerCase = {
  name: string;
  successStatus: number;
  isPost: boolean;
  seed: () => void;
  call: (opts: ReqOpts) => Promise<Response>;
  expectNoSideEffects: () => void;
};

let seededSnapshot: string | undefined;

function seedTwo() {
  seedHistory([makeRecord("rec-1"), makeRecord("rec-2")]);
  seededSnapshot = memFs.get(HISTORY_FILE);
}

function expectHistoryUntouched() {
  expect(fsMock.readFile).not.toHaveBeenCalled();
  expect(fsMock.writeFile).not.toHaveBeenCalled();
  expect(fsMock.rename).not.toHaveBeenCalled();
  expect(fsMock.mkdir).not.toHaveBeenCalled();
  expect(memFs.get(HISTORY_FILE)).toBe(seededSnapshot);
}

const HANDLERS: HandlerCase[] = [
  {
    name: "POST /api/send-invoice-email",
    successStatus: 200,
    isPost: true,
    seed: seedTwo,
    call: (opts) =>
      sendInvoiceEmailPOST(
        buildRequest("/api/send-invoice-email", {
          method: "POST",
          body: sendEmailBody(),
          ...opts,
        }),
      ),
    expectNoSideEffects: () => {
      expect(sendMock).not.toHaveBeenCalled();
      expectHistoryUntouched();
    },
  },
  {
    name: "GET /api/invoice-history",
    successStatus: 200,
    isPost: false,
    seed: seedTwo,
    call: (opts) =>
      historyGET(
        buildRequest("/api/invoice-history", { method: "GET", ...opts }),
      ),
    expectNoSideEffects: () => {
      expect(sendMock).not.toHaveBeenCalled();
      expectHistoryUntouched();
    },
  },
  {
    name: "POST /api/invoice-history",
    successStatus: 201,
    isPost: true,
    seed: seedTwo,
    call: (opts) =>
      historyPOST(
        buildRequest("/api/invoice-history", {
          method: "POST",
          body: makeRecord("rec-new"),
          ...opts,
        }),
      ),
    expectNoSideEffects: () => {
      expect(sendMock).not.toHaveBeenCalled();
      expectHistoryUntouched();
    },
  },
  {
    name: "DELETE /api/invoice-history/[id]",
    successStatus: 200,
    isPost: false,
    seed: seedTwo,
    call: (opts) =>
      historyDELETE(
        buildRequest("/api/invoice-history/rec-1", {
          method: "DELETE",
          ...opts,
        }),
        { params: Promise.resolve({ id: "rec-1" }) },
      ),
    expectNoSideEffects: () => {
      expect(sendMock).not.toHaveBeenCalled();
      expectHistoryUntouched();
    },
  },
];

const POST_HANDLERS = HANDLERS.filter((h) => h.isPost);

beforeEach(() => {
  memFs.clear();
  fsState.delayMs = 0;
  seededSnapshot = undefined;
  vi.clearAllMocks();
  sendMock.mockImplementation(async () => ({
    data: { id: "email_123" },
    error: null,
  }));
  vi.stubEnv("NODE_ENV", "development");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Fixture sanity
// ---------------------------------------------------------------------------

describe("fixtures", () => {
  it("makeRecord passes the history record shape and INVALID_RECORD does not", () => {
    expect(invoiceSchema.safeParse(makeRecord("x").invoiceData).success).toBe(
      true,
    );
    expect(invoiceSchema.safeParse(INVALID_RECORD.invoiceData).success).toBe(
      false,
    );
  });

  it("NextRequest keeps the explicit Host header and URL host", () => {
    const lan = buildRequest("/api/invoice-history", { host: LAN_HOST });
    expect(lan.headers.get("host")).toBe(LAN_HOST);
    expect(lan.nextUrl.host).toBe(LAN_HOST);

    // The raw Host header is preserved verbatim for loopback literals...
    const v4 = buildRequest("/api/invoice-history", { host: "127.0.0.1:3000" });
    expect(v4.headers.get("host")).toBe("127.0.0.1:3000");
    const v6 = buildRequest("/api/invoice-history", { host: "[::1]:3000" });
    expect(v6.headers.get("host")).toBe("[::1]:3000");
    // ...but Next's NextURL normalizes 127.x / [::1] to "localhost", so
    // req.nextUrl.host is not the raw Host value. Guards should read the
    // Host header (or req.url), not nextUrl, to see what the client sent.
    expect(v4.nextUrl.host).toBe("localhost:3000");
    expect(v6.nextUrl.host).toBe("localhost:3000");
  });
});

// ---------------------------------------------------------------------------
// Bug A: Resend failures are reported as success
// ---------------------------------------------------------------------------

describe("Bug A: Resend error results", () => {
  it("[A1] returns 502 with the Resend message when send resolves with an error", async () => {
    sendMock.mockResolvedValueOnce({
      data: null,
      error: {
        name: "validation_error",
        message: "The example.com domain is not verified",
      },
    });

    const res = await HANDLERS[0].call({});
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(502);
    const json = (await res.json()) as { error?: unknown };
    expect(typeof json.error).toBe("string");
    expect(json.error as string).toContain("domain is not verified");
  });

  it("[A control] returns 200 when send resolves with data", async () => {
    sendMock.mockResolvedValueOnce({ data: { id: "abc" }, error: null });

    const res = await HANDLERS[0].call({});
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Bug B: the local-only guard must check the Host, Sec-Fetch-Site and
// Content-Type, not only NODE_ENV
// ---------------------------------------------------------------------------

describe("Bug B: non-loopback Host is rejected with 404", () => {
  it.each(HANDLERS.map((h) => [h.name, h] as const))(
    "[B-host] %s with Host 192.168.1.20:3000 returns 404 with no side effects",
    async (_name, h) => {
      h.seed();
      const res = await h.call({ host: LAN_HOST });
      expect(res.status).toBe(404);
      h.expectNoSideEffects();
    },
  );
});

describe("Bug B controls: loopback hosts are allowed", () => {
  const LOOPBACK = ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"];
  const cases = HANDLERS.flatMap((h) =>
    LOOPBACK.map((host) => [h.name, host, h] as const),
  );

  it.each(cases)(
    "[B-host control] %s with Host %s is allowed",
    async (_name, host, h) => {
      h.seed();
      const res = await h.call({ host });
      expect(res.status).toBe(h.successStatus);
    },
  );
});

describe("Bug B: cross-site / same-site Sec-Fetch-Site is rejected with 403", () => {
  const cases = HANDLERS.flatMap((h) =>
    ["cross-site", "same-site"].map((v) => [h.name, v, h] as const),
  );

  it.each(cases)(
    "[B-fetch-site] %s with Sec-Fetch-Site %s returns 403 with no side effects",
    async (_name, value, h) => {
      h.seed();
      const res = await h.call({ headers: { "sec-fetch-site": value } });
      expect(res.status).toBe(403);
      h.expectNoSideEffects();
    },
  );
});

describe("Bug B controls: same-origin / none / absent Sec-Fetch-Site are allowed", () => {
  const cases = HANDLERS.flatMap((h) =>
    ["same-origin", "none", "(absent)"].map((v) => [h.name, v, h] as const),
  );

  it.each(cases)(
    "[B-fetch-site control] %s with Sec-Fetch-Site %s is allowed",
    async (_name, value, h) => {
      h.seed();
      const headers: Record<string, string> =
        value === "(absent)" ? {} : { "sec-fetch-site": value };
      const res = await h.call({ headers });
      expect(res.status).toBe(h.successStatus);
    },
  );
});

describe("Bug B: non-JSON Content-Type on POST is rejected with 415", () => {
  it.each(POST_HANDLERS.map((h) => [h.name, h] as const))(
    "[B-content-type] %s with Content-Type text/plain returns 415 with no side effects",
    async (_name, h) => {
      h.seed();
      const res = await h.call({ headers: { "content-type": "text/plain" } });
      expect(res.status).toBe(415);
      h.expectNoSideEffects();
    },
  );

  it.each(POST_HANDLERS.map((h) => [h.name, h] as const))(
    "[B-content-type] %s with no Content-Type returns 415 with no side effects",
    async (_name, h) => {
      h.seed();
      const res = await h.call({ noContentType: true });
      expect(res.status).toBe(415);
      h.expectNoSideEffects();
    },
  );
});

describe("Bug B controls: JSON Content-Type on POST is allowed", () => {
  const cases = POST_HANDLERS.flatMap((h) =>
    ["application/json", "application/json; charset=utf-8"].map(
      (ct) => [h.name, ct, h] as const,
    ),
  );

  it.each(cases)(
    "[B-content-type control] %s with Content-Type %s is allowed",
    async (_name, ct, h) => {
      h.seed();
      const res = await h.call({ headers: { "content-type": ct } });
      expect(res.status).toBe(h.successStatus);
    },
  );
});

// ---------------------------------------------------------------------------
// Bug C: the history store must not wipe or lose data
// ---------------------------------------------------------------------------

const getHistory = () => HANDLERS[1].call({});
const postHistory = (record: unknown) =>
  historyPOST(
    buildRequest("/api/invoice-history", { method: "POST", body: record }),
  );
const deleteHistory = (id: string) =>
  historyDELETE(
    buildRequest(`/api/invoice-history/${id}`, { method: "DELETE" }),
    { params: Promise.resolve({ id }) },
  );

describe("Bug C1: history file with invalid JSON", () => {
  const CORRUPT = '[{"id":';

  it("[C1] GET returns 500", async () => {
    memFs.set(HISTORY_FILE, CORRUPT);
    const res = await getHistory();
    expect(res.status).toBe(500);
  });

  it("[C1] POST returns 500 and leaves the file byte-for-byte unchanged", async () => {
    memFs.set(HISTORY_FILE, CORRUPT);
    const res = await postHistory(makeRecord("rec-new"));
    expect(res.status).toBe(500);
    expect(memFs.get(HISTORY_FILE)).toBe(CORRUPT);
  });

  it("[C1] DELETE returns 500 and leaves the file byte-for-byte unchanged", async () => {
    memFs.set(HISTORY_FILE, CORRUPT);
    const res = await deleteHistory("rec-1");
    expect(res.status).toBe(500);
    expect(memFs.get(HISTORY_FILE)).toBe(CORRUPT);
  });
});

describe("Bug C2: history file with one record that fails the schema", () => {
  beforeEach(() => {
    seedHistory([makeRecord("rec-1"), INVALID_RECORD, makeRecord("rec-2")]);
  });

  it("[C2] GET returns 200 with exactly the 2 valid records", async () => {
    const res = await getHistory();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { id: string }[];
    expect(json.map((r) => r.id)).toEqual(["rec-1", "rec-2"]);
  });

  it("[C2] GET reports how many saved records are hidden", async () => {
    const res = await getHistory();
    expect(res.headers.get("x-hidden-records")).toBe("1");
  });

  it("[C2] POST returns 201 and keeps all 3 original entries plus the new one", async () => {
    const res = await postHistory(makeRecord("rec-new"));
    expect(res.status).toBe(201);

    const stored = storedHistory();
    expect(stored).toHaveLength(4);
    expect(storedIds()).toEqual(["rec-1", "old-1", "rec-2", "rec-new"]);
    expect(stored.find((r) => (r as { id: string }).id === "old-1")).toEqual(
      INVALID_RECORD,
    );
  });

  it("[C2] DELETE of a valid id preserves the invalid entry and the other valid one", async () => {
    const res = await deleteHistory("rec-1");
    expect(res.status).toBe(200);

    expect(storedIds()).toEqual(["old-1", "rec-2"]);
    const stored = storedHistory();
    expect(stored.find((r) => (r as { id: string }).id === "old-1")).toEqual(
      INVALID_RECORD,
    );
  });
});

describe("Bug C3 controls: missing history file", () => {
  it("[C3 control] GET returns 200 []", async () => {
    const res = await getHistory();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("[C3 control] POST creates the file with one record", async () => {
    const res = await postHistory(makeRecord("rec-new"));
    expect(res.status).toBe(201);
    expect(storedIds()).toEqual(["rec-new"]);
  });
});

describe("Bug C4: concurrent writes", () => {
  it("[C4] two concurrent POSTs both end up in the stored array", async () => {
    seedHistory([makeRecord("rec-1")]);
    fsState.delayMs = 10;

    const [resA, resB] = await Promise.all([
      postHistory(makeRecord("rec-a")),
      postHistory(makeRecord("rec-b")),
    ]);

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);
    expect(storedIds().sort()).toEqual(["rec-1", "rec-a", "rec-b"]);
  });

  it("[C4] concurrent POST and DELETE do not lose the new record", async () => {
    seedHistory([makeRecord("rec-1"), makeRecord("rec-2")]);
    fsState.delayMs = 10;

    const [resPost, resDel] = await Promise.all([
      postHistory(makeRecord("rec-new")),
      deleteHistory("rec-1"),
    ]);

    expect(resPost.status).toBe(201);
    expect(resDel.status).toBe(200);
    expect(storedIds().sort()).toEqual(["rec-2", "rec-new"]);
  });
});

function expectAtomicWrite() {
  const directWrites = fsMock.writeFile.mock.calls.filter(
    (c) => String(c[0]) === HISTORY_FILE,
  );
  expect(
    directWrites.length,
    "writeFile must never target the history file directly",
  ).toBe(0);

  expect(fsMock.rename).toHaveBeenCalledWith(expect.any(String), HISTORY_FILE);
  for (const [from, to] of fsMock.rename.mock.calls) {
    if (String(to) !== HISTORY_FILE) continue;
    expect(String(from)).not.toBe(HISTORY_FILE);
    // Temp file must be in the same directory so rename is atomic.
    expect(join(String(from), "..")).toBe(HISTORY_DIR);
    // And it must have been written with writeFile first.
    expect(fsMock.writeFile.mock.calls.map((c) => String(c[0]))).toContain(
      String(from),
    );
  }
}

describe("Bug C5: atomic writes (temp file + rename)", () => {
  it("[C5] POST writes via temp file + rename", async () => {
    seedHistory([makeRecord("rec-1")]);
    const res = await postHistory(makeRecord("rec-new"));
    expect(res.status).toBe(201);
    expectAtomicWrite();
    expect(storedIds()).toEqual(["rec-1", "rec-new"]);
  });

  it("[C5] POST to a missing file writes via temp file + rename", async () => {
    const res = await postHistory(makeRecord("rec-new"));
    expect(res.status).toBe(201);
    expectAtomicWrite();
    expect(storedIds()).toEqual(["rec-new"]);
  });

  it("[C5] DELETE writes via temp file + rename", async () => {
    seedHistory([makeRecord("rec-1"), makeRecord("rec-2")]);
    const res = await deleteHistory("rec-1");
    expect(res.status).toBe(200);
    expectAtomicWrite();
    expect(storedIds()).toEqual(["rec-2"]);
  });
});

// ---------------------------------------------------------------------------
// Windows: the target file can be briefly locked (antivirus, indexer, editor
// preview), making rename fail with EPERM/EBUSY/EACCES.
// ---------------------------------------------------------------------------

function lockedError(code: string) {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), {
    code,
  });
}

function tempFilesLeft() {
  return [...memFs.keys()].filter((key) => key.endsWith(".tmp"));
}

describe("Windows file locks on the history file", () => {
  beforeEach(() => {
    seedTwo();
  });

  it("retries a briefly locked rename and saves the record", async () => {
    fsMock.rename
      .mockRejectedValueOnce(lockedError("EPERM"))
      .mockRejectedValueOnce(lockedError("EBUSY"));

    const res = await postHistory(makeRecord("rec-new"));

    expect(res.status).toBe(201);
    expect(storedIds()).toEqual(["rec-1", "rec-2", "rec-new"]);
    expect(tempFilesLeft()).toEqual([]);
  });

  it("gives up on a persistent lock with 500, keeps the original and removes the temp file", async () => {
    fsMock.rename.mockRejectedValue(lockedError("EPERM"));

    const res = await postHistory(makeRecord("rec-new"));

    expect(res.status).toBe(500);
    expect(memFs.get(HISTORY_FILE)).toBe(seededSnapshot);
    expect(tempFilesLeft()).toEqual([]);
  });
});
