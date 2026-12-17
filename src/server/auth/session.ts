import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db/client";
import { adminRoles, adminSessions, adminUsers } from "@/db/schema";
import { SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS } from "@/lib/auth-shared";
import { ROLE_PERMISSIONS, type RoleKey } from "@/lib/permissions";

export type SessionUser = { sessionId: string; userId: string; email: string; fullName: string; roleKey: string; permissions: readonly string[] };

const TOUCH_AFTER_MS = 5 * 60 * 1000;
const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** Creates a session and returns the raw token. Only its SHA-256 hash is stored. */
export async function createSession(userId: string, meta: { ip: string | null; userAgent: string | null }): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(adminSessions).values({
    userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_ABSOLUTE_SECONDS * 1000),
    ipAddress: meta.ip, userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  // Housekeeping: this user's dead sessions are of no further use.
  await db.delete(adminSessions).where(and(eq(adminSessions.userId, userId), or(lt(adminSessions.expiresAt, new Date()), lt(adminSessions.lastSeenAt, new Date(Date.now() - SESSION_IDLE_SECONDS * 1000)))));
  return token;
}

/**
 * The signed-in user for a token, or null. Read from the database on every call, so logout, deactivation
 * and role changes take effect on the very next request. Permissions come from src/lib/permissions.ts.
 */
export async function readSession(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .select({
      sessionId: adminSessions.id, expiresAt: adminSessions.expiresAt, lastSeenAt: adminSessions.lastSeenAt,
      userId: adminUsers.id, email: adminUsers.email, fullName: adminUsers.fullName, isActive: adminUsers.isActive, roleKey: adminRoles.key,
    })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminSessions.userId, adminUsers.id))
    .innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id))
    .where(and(eq(adminSessions.tokenHash, hashToken(token)), isNull(adminSessions.revokedAt)))
    .limit(1);
  const now = Date.now();
  if (!row || !row.isActive || row.expiresAt.getTime() <= now || now - row.lastSeenAt.getTime() > SESSION_IDLE_SECONDS * 1000) return null;
  if (now - row.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
    await db.update(adminSessions).set({ lastSeenAt: new Date(now) }).where(eq(adminSessions.id, row.sessionId));
  }
  const { sessionId, userId, email, fullName, roleKey } = row;
  return { sessionId, userId, email, fullName, roleKey, permissions: ROLE_PERMISSIONS[roleKey as RoleKey] ?? [] };
}

export async function revokeSession(token: string | null | undefined): Promise<void> {
  if (!token) return;
  await db.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.tokenHash, hashToken(token)), isNull(adminSessions.revokedAt)));
}
