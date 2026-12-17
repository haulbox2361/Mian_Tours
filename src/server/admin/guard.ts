import "server-only";
import { cookies, headers } from "next/headers";
import { sessionCookieName } from "@/lib/auth-shared";
import { clientIp } from "@/lib/client-ip";
import { AppError, toResult, type ActionResult } from "@/lib/errors";
import { readSession, type SessionUser } from "@/server/auth/session";
import type { Actor } from "./actor";

export async function getCurrentUser(): Promise<SessionUser | null> {
  return readSession((await cookies()).get(sessionCookieName())?.value);
}

/**
 * Who is calling an admin page, route or server action. Checked here as well as in the proxy, because
 * a server action can be posted to any URL: the proxy is a convenience, this is the security boundary.
 */
export async function getAdminActor(): Promise<Actor> {
  const user = await getCurrentUser();
  if (!user) throw new AppError("Your session has ended. Sign in again.", "UNAUTHENTICATED");
  return { id: user.userId, label: user.fullName, permissions: user.permissions, ip: clientIp(await headers()) };
}

/** Wraps a server action: authenticates, runs it, returns the shared ActionResult shape and never leaks internals. */
export async function adminAction<T>(fn: (actor: Actor) => Promise<T>): Promise<ActionResult<T>> {
  return toResult(async () => fn(await getAdminActor()));
}
