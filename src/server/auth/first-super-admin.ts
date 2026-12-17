/** One-time creation of the first Super Admin. Used by `npm run admin:create`, so no "server-only" import. */
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import * as s from "../../db/schema";
import { hashPassword, passwordProblem } from "./password";

export class SetupError extends Error {}

export async function superAdminExists(db: PostgresJsDatabase<typeof s>): Promise<boolean> {
  const rows = await db.select({ id: s.adminUsers.id }).from(s.adminUsers)
    .innerJoin(s.adminRoles, eq(s.adminUsers.roleId, s.adminRoles.id)).where(eq(s.adminRoles.key, "super_admin")).limit(1);
  return rows.length > 0;
}

export async function createFirstSuperAdmin(db: PostgresJsDatabase<typeof s>, input: { email: string; fullName: string; password: string }): Promise<{ id: string; email: string }> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (!z.email().max(254).safeParse(email).success) throw new SetupError("Enter a valid email address.");
  if (fullName.length < 2 || fullName.length > 100) throw new SetupError("Enter the person's full name.");
  const problem = passwordProblem(input.password);
  if (problem) throw new SetupError(problem);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    // Two people running the script at once must not both succeed.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('mian-tours:first-super-admin'))`);
    if (await superAdminExists(tx as unknown as PostgresJsDatabase<typeof s>)) throw new SetupError("A Super Admin already exists. Nothing was changed.");
    const [role] = await tx.select({ id: s.adminRoles.id }).from(s.adminRoles).where(eq(s.adminRoles.key, "super_admin"));
    if (!role) throw new SetupError("Roles are missing. Run `npm run db:seed:reference` first.");
    const [clash] = await tx.select({ id: s.adminUsers.id }).from(s.adminUsers).where(eq(sql`lower(${s.adminUsers.email})`, email));
    if (clash) throw new SetupError("An account with this email already exists.");
    const [user] = await tx.insert(s.adminUsers).values({ email, fullName, passwordHash, roleId: role.id }).returning({ id: s.adminUsers.id, email: s.adminUsers.email });
    await tx.insert(s.auditLogs).values({ actorId: user.id, actorLabel: "Setup script", action: "create", entityType: "admin_user", entityId: user.id, summary: "First Super Admin created" });
    return user;
  });
}
