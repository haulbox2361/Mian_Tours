import "server-only";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { adminSessions, adminUsers } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit } from "@/server/audit";
import { hitRateLimit } from "@/server/rate-limit";
import type { Actor } from "@/server/admin/actor";
import { MAX_PASSWORD_LENGTH, hashPassword, passwordProblem, verifyPassword } from "./password";
import { cancelResetTokens } from "./reset-tokens";

/** The signed-in person changes their own password. Every other session of theirs is signed out. */
export async function changeOwnPassword(actor: Actor, sessionId: string, input: { current: string; next: string; repeat: string }): Promise<void> {
  if (!actor.id) throw new AppError("Sign in again.", "UNAUTHENTICATED");
  // Limits guessing the current password from a computer somebody left signed in.
  if (!(await hitRateLimit(`password-change:${actor.id}`, 5, 15 * 60)).allowed) throw new AppError("Too many attempts. Wait 15 minutes and try again.", "RATE_LIMITED");
  const bad = (field: string, message: string) => new AppError(message, "VALIDATION", { [field]: [message] });
  const [user] = await db.select({ passwordHash: adminUsers.passwordHash }).from(adminUsers).where(eq(adminUsers.id, actor.id));
  if (!user || input.current.length > MAX_PASSWORD_LENGTH || !(await verifyPassword(user.passwordHash, input.current))) throw bad("current", "Your current password is not correct.");
  const problem = passwordProblem(input.next);
  if (problem) throw bad("next", problem);
  if (input.next !== input.repeat) throw bad("repeat", "The new passwords do not match.");
  if (input.next === input.current) throw bad("next", "Choose a different password from the current one.");
  const passwordHash = await hashPassword(input.next);
  await db.transaction(async (tx) => {
    await tx.update(adminUsers).set({ passwordHash }).where(eq(adminUsers.id, actor.id!));
    await tx.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.userId, actor.id!), ne(adminSessions.id, sessionId), isNull(adminSessions.revokedAt)));
    await cancelResetTokens(tx, actor.id!);
    await writeAudit(tx, actor, { action: "password_change", entityType: "admin_user", entityId: actor.id! });
  });
}
