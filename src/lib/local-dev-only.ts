import { NextResponse } from "next/server";

/**
 * Routes that touch private data (local invoice history) or send email on the
 * user's behalf are only meant to be used from this machine, on `next dev`.
 *
 * Layers (the dev script also binds the server to 127.0.0.1, which is what
 * keeps other machines on the network out):
 * 1. NODE_ENV must be "development" (`next dev`); any build/deployment is "production".
 * 2. The Host header must be loopback. Blocks DNS-rebinding attacks, where a
 *    malicious site points its own domain at 127.0.0.1.
 * 3. Sec-Fetch-Site, when the browser sends it, must be same-origin or none.
 *    Blocks other websites from making the user's browser call these routes.
 * 4. Requests with a body must be application/json, so a cross-site "simple"
 *    request (text/plain, no CORS preflight) cannot reach the handler.
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

const METHODS_WITH_BODY = new Set(["POST", "PUT", "PATCH"]);

function hostnameFromHostHeader(host: string): string {
  // "[::1]:3000" -> "[::1]", "localhost:3000" -> "localhost"
  const ipv6 = /^(\[[^\]]+\])(?::\d+)?$/.exec(host);
  if (ipv6?.[1]) return ipv6[1].toLowerCase();
  return host.replace(/:\d+$/, "").toLowerCase();
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/** Returns an error response when the request is not allowed, otherwise null. */
export function rejectUnlessLocalDevServer(req: Request): NextResponse | null {
  if (process.env.NODE_ENV !== "development") {
    return errorResponse("Not found", 404);
  }

  // Read the raw header: NextRequest.nextUrl normalises 127.0.0.1/[::1] to localhost
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (!LOOPBACK_HOSTNAMES.has(hostnameFromHostHeader(host))) {
    return errorResponse("Not found", 404);
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && !ALLOWED_FETCH_SITES.has(fetchSite.toLowerCase())) {
    return errorResponse("Cross-site requests are not allowed", 403);
  }

  if (METHODS_WITH_BODY.has(req.method.toUpperCase())) {
    const contentType = req.headers.get("content-type") ?? "";
    if (!/^application\/json\s*(;|$)/i.test(contentType)) {
      return errorResponse("Content-Type must be application/json", 415);
    }
  }

  return null;
}
