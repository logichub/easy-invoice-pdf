import { NextResponse } from "next/server";

/**
 * Routes that touch private data (local invoice history) or send email on the
 * user's behalf are only meant to run on a local `next dev` server.
 *
 * `next dev` sets NODE_ENV to "development"; `next build` / `next start` and any
 * hosted deployment use "production". This check runs on the server, so it
 * cannot be bypassed from the browser.
 */
function isLocalDevServer(): boolean {
  return process.env.NODE_ENV === "development";
}

/** Returns a 404 response when not running on a local dev server, otherwise null. */
export function rejectUnlessLocalDevServer(): NextResponse | null {
  if (isLocalDevServer()) {
    return null;
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
