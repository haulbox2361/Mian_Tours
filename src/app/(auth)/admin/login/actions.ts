"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_ABSOLUTE_SECONDS, safeNextPath, sessionCookieName, sessionCookieOptions } from "@/lib/auth-shared";
import { clientIp } from "@/lib/client-ip";
import { toResult } from "@/lib/errors";
import { login } from "@/server/auth/login";
import { revokeSession } from "@/server/auth/session";

export type LoginState = { error: string; email: string } | null;

/** The one public admin action: everything it does is behind the password check and rate limits in login(). */
export async function loginAction(_previous: LoginState, fd: FormData): Promise<LoginState> {
  const text = (key: string) => { const v = fd.get(key); return typeof v === "string" ? v : ""; };
  const h = await headers();
  const jar = await cookies();
  const result = await toResult(() => login({ email: text("email"), password: text("password"), ip: clientIp(h), userAgent: h.get("user-agent") }));
  if (!result.ok) return { error: result.error, email: text("email").slice(0, 254) };
  await revokeSession(jar.get(sessionCookieName())?.value); // signing in again replaces this browser's old session
  jar.set(sessionCookieName(), result.data, sessionCookieOptions(SESSION_ABSOLUTE_SECONDS));
  redirect(safeNextPath(text("next")));
}
