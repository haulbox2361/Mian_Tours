import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, like, or } from "drizzle-orm";
import { db } from "@/db/client";
import { adminSessions, adminUsers, passwordResetTokens, rateLimits } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit, type Executor } from "@/server/audit";
import { hitRateLimit } from "@/server/rate-limit";
import { hashPassword, passwordProblem } from "./password";

/** A password link works once, for this long. */
export const RESET_LINK_HOURS = 24;
export const REDEEM_LIMIT = 10; // per address per 15 minutes
const BAD_LINK = "This link is no longer valid. Ask a Super Admin for a new one.";
const hashToken = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");

/** Makes a new link token and cancels earlier unused ones. The caller checks permission and writes the audit entry. */
export async function issueResetToken(ex: Executor, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + RESET_LINK_HOURS * 3600_000);
  await cancelResetTokens(ex, userId);
  await ex.insert(passwordResetTokens).values({ userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function cancelResetTokens(ex: Executor, userId: string): Promise<void> {
  await ex.update(passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)));
}

/** Forgets the sign-in attempt counters for one account, so a person with a new password is not kept waiting. */
export async function clearLoginLimits(email: string): Promise<void> {
  const id = createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 32);
  await db.delete(rateLimits).where(or(like(rateLimits.key, `login-pair:${id}:%`), eq(rateLimits.key, `login-account:${id}`)));
}

/** Sets a new password from a link. Public: the token is the only proof, so it is single-use and rate limited. */
export async function redeemResetToken(input: { token: string; password: string; ip: string | null }): Promise<void> {
  if (!(await hitRateLimit(`reset:${input.ip ?? "unknown"}`, REDEEM_LIMIT, 15 * 60)).allowed) {
    throw new AppError("Too many attempts. Wait 15 minutes and try again.", "RATE_LIMITED");
  }
  const problem = passwordProblem(input.password);
  if (problem) throw new AppError(problem);
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.token)) throw new AppError(BAD_LINK, "NOT_FOUND");
  const passwordHash = await hashPassword(input.password);

  const email = await db.transaction(async (tx) => {
    // Claiming the token and checking it is one statement: two simultaneous uses cannot both win.
    const [claimed] = await tx.update(passwordResetTokens).set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.tokenHash, hashToken(input.token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ userId: passwordResetTokens.userId });
    if (!claimed) throw new AppError(BAD_LINK, "NOT_FOUND");
    const [user] = await tx.update(adminUsers).set({ passwordHash, mustChangePassword: false, failedLoginCount: 0 })
      .where(and(eq(adminUsers.id, claimed.userId), eq(adminUsers.isActive, true)))
      .returning({ id: adminUsers.id, email: adminUsers.email, fullName: adminUsers.fullName });
    if (!user) throw new AppError(BAD_LINK, "NOT_FOUND");
    await tx.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.userId, user.id), isNull(adminSessions.revokedAt)));
    await writeAudit(tx, { id: user.id, label: user.fullName, permissions: [], ip: input.ip }, { action: "password_set", entityType: "admin_user", entityId: user.id });
    return user.email;
  });
  await clearLoginLimits(email);
}
