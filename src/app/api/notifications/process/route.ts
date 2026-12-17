import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getCronSecret } from "@/server/notifications/config";
import { dispatchPendingEmails } from "@/server/notifications/dispatch";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/** Constant-time comparison so the secret cannot be guessed from response timing. */
function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Sends waiting e-mails and retries failed ones. Meant for a scheduler (Vercel Cron, cron-job.org, a server cron):
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://your-site/api/notifications/process
 * Without CRON_SECRET (24+ characters) set on the server the route does not exist, so it cannot be abused.
 */
async function handle(request: Request): Promise<NextResponse> {
  const secret = getCronSecret();
  if (!secret) return new NextResponse("Not found", { status: 404, headers });
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !sameSecret(token, secret)) return new NextResponse("Unauthorized", { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } });
  try {
    return NextResponse.json({ ok: true, ...(await dispatchPendingEmails({ limit: 50 })) }, { headers });
  } catch (err) {
    console.error("[notifications] scheduled processing failed", err);
    return NextResponse.json({ ok: false, error: "Processing failed." }, { status: 500, headers });
  }
}

export const GET = handle;
export const POST = handle;
