import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq, like, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { adminUsers, rateLimits } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit } from "@/server/audit";
import { hitRateLimit } from "@/server/rate-limit";
import { MAX_PASSWORD_LENGTH, hashPassword, verifyPassword } from "./password";
import { createSession } from "./session";

const WINDOW_SECONDS = 15 * 60;
/** Attempts per 15 minutes: one address on one account, one address on any account, one account from anywhere. */
export const LOGIN_LIMITS = { pair: 5, ip: 20, account: 30 };

const BAD_LOGIN = "The email or password is not correct.";
const TOO_MANY = "Too many sign-in attempts. Wait 15 minutes and try again.";

let dummy: Promise<string> | undefined;
/** Unknown emails are checked against a throwaway hash so they take as long as real ones. */
const dummyHash = () => (dummy ??= hashPassword(randomBytes(32).toString("hex")));

/** Checks the credentials and returns a new session token. Every failure looks the same to the caller. */
export async function login(input: { email: string; password: string; ip: string | null; userAgent: string | null }): Promise<string> {
  const email = input.email.trim().toLowerCase();
  if (!email || email.length > 254 || !input.password || input.password.length > MAX_PASSWORD_LENGTH) throw new AppError(BAD_LOGIN, "UNAUTHENTICATED");

  const id = createHash("sha256").update(email).digest("hex").slice(0, 32); // no email addresses in the counter table
  const ip = input.ip ?? "unknown";
  const limits: [string, number][] = [[`login-ip:${ip}`, LOGIN_LIMITS.ip], [`login-pair:${id}:${ip}`, LOGIN_LIMITS.pair], [`login-account:${id}`, LOGIN_LIMITS.account]];
  // In order, stopping at the first limit, so a blocked address cannot keep using up the account's allowance.
  for (const [key, limit] of limits) {
    if (!(await hitRateLimit(key, limit, WINDOW_SECONDS)).allowed) throw new AppError(TOO_MANY, "RATE_LIMITED");
  }

  const [user] = await db.select().from(adminUsers).where(eq(sql`lower(${adminUsers.email})`, email)).limit(1);
  const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyHash()), input.password);
  if (!user || !passwordOk || !user.isActive) {
    if (user) {
      await db.update(adminUsers).set({ failedLoginCount: sql`${adminUsers.failedLoginCount} + 1` }).where(eq(adminUsers.id, user.id));
      await writeAudit(db, { id: user.id, label: user.fullName, permissions: [], ip: input.ip }, { action: "login_failed", entityType: "admin_user", entityId: user.id });
    }
    throw new AppError(BAD_LOGIN, "UNAUTHENTICATED");
  }

  const token = await createSession(user.id, input);
  await db.update(adminUsers).set({ failedLoginCount: 0, lastLoginAt: new Date() }).where(eq(adminUsers.id, user.id));
  await db.delete(rateLimits).where(like(rateLimits.key, `login-pair:${id}:%`));
  await writeAudit(db, { id: user.id, label: user.fullName, permissions: [], ip: input.ip }, { action: "login", entityType: "admin_user", entityId: user.id });
  return token;
}
