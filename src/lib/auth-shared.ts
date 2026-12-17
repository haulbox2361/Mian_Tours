/** Small pure rules shared by the proxy, the server and the login screen. No secrets, no database. */

/** In production the __Host- prefix makes the browser require Secure, path=/ and no Domain. */
export const sessionCookieName = () => (process.env.NODE_ENV === "production" ? "__Host-mt_admin" : "mt_admin");

export const sessionCookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: maxAgeSeconds,
});

export const SESSION_ABSOLUTE_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_IDLE_SECONDS = 8 * 60 * 60;

export const LOGIN_PATH = "/admin/login";
export const RESET_PATH = "/admin/reset-password";

/** Where to go after signing in. Only paths inside /admin are accepted, so the link can never send anyone off-site. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 500 || /[\\\u0000-\u001f]/.test(value)) return "/admin";
  let url: URL;
  try { url = new URL(value, "http://internal.invalid"); } catch { return "/admin"; }
  const inside = url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  if (!value.startsWith("/") || url.origin !== "http://internal.invalid" || !inside || url.pathname === LOGIN_PATH) return "/admin";
  return url.pathname + url.search;
}
