import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, RESET_PATH, safeNextPath, sessionCookieName } from "@/lib/auth-shared";
import { canOpen } from "@/lib/admin-sections";
import { showInternational } from "@/server/public/visibility";
import { readSession } from "@/server/auth/session";
import { publicSlugExists, type SlugKind } from "@/server/public/exists";

/**
 * Sends signed-out visitors to the login screen. This is for convenience only: every admin page, route and
 * server action checks the session again itself (src/server/admin/guard.ts). Admin responses are never cached or indexed.
 */
async function guardAdmin(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const hardening = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  const pass = () => NextResponse.next({ headers: hardening });
  if (pathname === LOGIN_PATH || pathname === RESET_PATH) return pass();

  const token = request.cookies.get(sessionCookieName())?.value;
  const isRead = request.method === "GET" || request.method === "HEAD";
  // A form submission with a cookie goes through: the action itself refuses a dead session and keeps what was typed.
  if (!isRead && token) return pass();
  try {
    const user = await readSession(token);
    if (user) {
      if (isRead && !canOpen(user.permissions, pathname)) return NextResponse.rewrite(new URL("/admin/no-access", request.url), { headers: hardening });
      return pass();
    }
  } catch (err) {
    console.error("[proxy] session check failed", err);
    return new NextResponse("The admin area is temporarily unavailable.", { status: 503, headers: hardening });
  }
  if (!isRead) return new NextResponse("Sign-in required.", { status: 401, headers: hardening });
  const url = new URL(LOGIN_PATH, request.url);
  const next = safeNextPath(pathname + search);
  if (next !== "/admin") url.searchParams.set("next", next);
  return NextResponse.redirect(url, { headers: hardening });
}

/**
 * Returns a real 404 for unknown destination / tour / package / legal URLs before any streaming starts.
 * Fails open: if the check itself errors (e.g. database down) the request continues to the page.
 */
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/admin" || request.nextUrl.pathname.startsWith("/admin/")) return guardAdmin(request);
  if (request.nextUrl.pathname === "/international") {
    try {
      // Switched off means the page does not exist: a real 404, not an empty page.
      if (!(await showInternational())) return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    } catch (err) {
      console.error("[proxy] international check failed", err);
    }
    return NextResponse.next();
  }
  const m = request.nextUrl.pathname.match(/^\/(destinations|tours|packages|legal)\/([^/]+)\/?$/);
  if (!m) return NextResponse.next();
  let slug: string;
  try { slug = decodeURIComponent(m[2]); } catch { return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 }); }
  try {
    if (!(await publicSlugExists(m[1] as SlugKind, slug))) {
      return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    }
  } catch (err) {
    console.error("[proxy] slug check failed, continuing", err);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/international", "/destinations/:slug", "/tours/:slug", "/packages/:slug", "/legal/:slug", "/admin", "/admin/:path*"] };
