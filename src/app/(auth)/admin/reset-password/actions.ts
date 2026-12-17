"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LOGIN_PATH, sessionCookieName, sessionCookieOptions } from "@/lib/auth-shared";
import { clientIp } from "@/lib/client-ip";
import { toResult } from "@/lib/errors";
import { redeemResetToken } from "@/server/auth/reset-tokens";
import { revokeSession } from "@/server/auth/session";

export type ResetState = { error: string } | null;

/** Public on purpose: the one-time token is the proof. All checks and limits are in redeemResetToken(). */
export async function redeemResetAction(_previous: ResetState, fd: FormData): Promise<ResetState> {
  const text = (k: string) => { const v = fd.get(k); return typeof v === "string" ? v : ""; };
  if (text("password") !== text("repeat")) return { error: "The passwords do not match." };
  const h = await headers();
  const result = await toResult(() => redeemResetToken({ token: text("token"), password: text("password"), ip: clientIp(h) }));
  if (!result.ok) return { error: result.error };
  // Whoever was signed in on this browser is signed out, so the next screen is a clean login.
  const jar = await cookies();
  await revokeSession(jar.get(sessionCookieName())?.value);
  jar.set(sessionCookieName(), "", sessionCookieOptions(0));
  redirect(`${LOGIN_PATH}?changed=1`);
}
