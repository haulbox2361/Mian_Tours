import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { adminRoles, adminSessions, adminUsers } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { ROLE_KEYS, ROLE_PERMISSIONS, hasPermission, type RoleKey } from "@/lib/permissions";
import { hashPassword } from "@/server/auth/password";
import { cancelResetTokens, clearLoginLimits, issueResetToken } from "@/server/auth/reset-tokens";
import { writeAudit, type Executor } from "@/server/audit";
import { requirePermission, type Actor } from "./actor";
import { isUniqueViolation, isUuid } from "./_shared";

const userInput = z.object({
  fullName: z.string().trim().min(2, "Enter the person's full name.").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.").max(254)),
  role: z.enum(ROLE_KEYS, "Choose a role."),
});

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const fields: Record<string, string[]> = {};
  for (const i of r.error.issues) (fields[String(i.path[0])] ??= []).push(i.message);
  throw new AppError("Please check the highlighted fields.", "VALIDATION", fields);
}

const columns = {
  id: adminUsers.id, fullName: adminUsers.fullName, email: adminUsers.email, isActive: adminUsers.isActive,
  awaitingPassword: adminUsers.mustChangePassword, lastLoginAt: adminUsers.lastLoginAt, createdAt: adminUsers.createdAt, role: adminRoles.key, roleName: adminRoles.name,
};
const select = () => db.select(columns).from(adminUsers).innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id));

export async function listUsers(actor: Actor) {
  requirePermission(actor, "admin_users:read");
  return select().orderBy(asc(adminUsers.fullName));
}

export async function getUser(actor: Actor, id: string) {
  requirePermission(actor, "admin_users:read");
  if (!isUuid(id)) return null;
  const [row] = await select().where(eq(adminUsers.id, id));
  return row ?? null;
}

async function roleId(ex: Executor, key: RoleKey): Promise<string> {
  const [role] = await ex.select({ id: adminRoles.id }).from(adminRoles).where(eq(adminRoles.key, key));
  if (!role) throw new AppError("Roles are missing. Run the reference seed.", "CONFLICT");
  return role.id;
}

/**
 * Runs a change to accounts one at a time, after confirming inside the lock that the caller is still allowed.
 * So two Super Admins removing each other at the same moment cannot leave nobody in charge.
 */
async function withAccountLock<T>(actor: Actor, fn: (tx: Executor) => Promise<T>): Promise<T> {
  requirePermission(actor, "admin_users:write");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('mian-tours:admin-accounts'))`);
    const [me] = await tx.select({ isActive: adminUsers.isActive, role: adminRoles.key }).from(adminUsers)
      .innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id)).where(eq(adminUsers.id, actor.id ?? "00000000-0000-0000-0000-000000000000"));
    if (!me?.isActive || !hasPermission(ROLE_PERMISSIONS[me.role as RoleKey] ?? [], "admin_users:write")) throw new AppError("You do not have permission to do this.", "FORBIDDEN");
    return fn(tx);
  });
}

async function find(ex: Executor, id: string) {
  const [row] = isUuid(id) ? await ex.select(columns).from(adminUsers).innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id)).where(eq(adminUsers.id, id)) : [];
  if (!row) throw new AppError("That account was not found.", "NOT_FOUND");
  return row;
}

const emailTaken = () => new AppError("An account with this email already exists.", "CONFLICT", { email: ["Already in use."] });

/** Creates an account with no usable password. The person sets one from a password link. */
export async function createUser(actor: Actor, raw: unknown): Promise<{ id: string }> {
  requirePermission(actor, "admin_users:write");
  const input = parse(userInput, raw);
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  try {
    return await withAccountLock(actor, async (tx) => {
      const [user] = await tx.insert(adminUsers).values({ fullName: input.fullName, email: input.email, passwordHash, roleId: await roleId(tx, input.role), mustChangePassword: true }).returning({ id: adminUsers.id });
      await writeAudit(tx, actor, { action: "create", entityType: "admin_user", entityId: user.id, summary: input.email, changes: { role: input.role } });
      return user;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw emailTaken();
    throw err;
  }
}

export async function updateUser(actor: Actor, id: string, raw: unknown): Promise<void> {
  requirePermission(actor, "admin_users:write");
  const input = parse(userInput, raw);
  try {
    await withAccountLock(actor, async (tx) => {
      const before = await find(tx, id);
      if (id === actor.id && input.role !== before.role) throw new AppError("You cannot change your own role. Ask another Super Admin.", "CONFLICT");
      await tx.update(adminUsers).set({ fullName: input.fullName, email: input.email, roleId: await roleId(tx, input.role) }).where(eq(adminUsers.id, id));
      // A link sent to the old address must not keep working after the email is corrected.
      if (input.email !== before.email.toLowerCase()) await cancelResetTokens(tx, id);
      await writeAudit(tx, actor, { action: "update", entityType: "admin_user", entityId: id, summary: input.email, changes: { from: { fullName: before.fullName, email: before.email, role: before.role }, to: input } });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw emailTaken();
    throw err;
  }
}

/** Deactivating signs the person out everywhere and cancels their password links. Accounts are never deleted. */
export async function setUserActive(actor: Actor, id: string, active: boolean): Promise<void> {
  await withAccountLock(actor, async (tx) => {
    const user = await find(tx, id);
    if (id === actor.id) throw new AppError("You cannot deactivate your own account.", "CONFLICT");
    if (user.isActive === active) return;
    await tx.update(adminUsers).set({ isActive: active }).where(eq(adminUsers.id, id));
    // Revoked even on reactivation, so no old session or link ever comes back to life.
    await tx.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.userId, id), isNull(adminSessions.revokedAt)));
    await cancelResetTokens(tx, id);
    await writeAudit(tx, actor, { action: active ? "reactivate" : "deactivate", entityType: "admin_user", entityId: id, summary: user.email });
  });
}

/** A one-time link for a new or forgotten password. The token is returned once and only its hash is kept. */
export async function createPasswordLink(actor: Actor, id: string): Promise<{ token: string; expiresAt: Date }> {
  const { email, ...link } = await withAccountLock(actor, async (tx) => {
    const user = await find(tx, id);
    if (id === actor.id) throw new AppError("Use “My account” to change your own password.", "CONFLICT");
    if (!user.isActive) throw new AppError("Reactivate the account first.", "CONFLICT");
    const issued = await issueResetToken(tx, id);
    await writeAudit(tx, actor, { action: "password_link", entityType: "admin_user", entityId: id, summary: user.email });
    return { ...issued, email: user.email };
  });
  await clearLoginLimits(email);
  return link;
}
