/* Emergency only: a password link for a Super Admin who cannot sign in. Needs database access. npm run admin:reset-link -- owner@example.com */
import { createHash, randomBytes } from "node:crypto";
import { config } from "dotenv";
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/db/schema";

config({ path: ".env.local" });
config();

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const url = process.env.DATABASE_URL;
  if (!email || !url) throw new Error("Usage: npm run admin:reset-link -- <super admin email>   (DATABASE_URL must be set)");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema: s });
  try {
    const [user] = await db.select({ id: s.adminUsers.id }).from(s.adminUsers).innerJoin(s.adminRoles, eq(s.adminUsers.roleId, s.adminRoles.id))
      .where(and(eq(sql`lower(${s.adminUsers.email})`, email), eq(s.adminUsers.isActive, true), eq(s.adminRoles.key, "super_admin")));
    if (!user) throw new Error("No active Super Admin has that email.");
    const token = randomBytes(32).toString("base64url");
    await db.transaction(async (tx) => {
      await tx.update(s.passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(s.passwordResetTokens.userId, user.id), isNull(s.passwordResetTokens.usedAt)));
      await tx.insert(s.passwordResetTokens).values({ userId: user.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600_000) });
      await tx.insert(s.auditLogs).values({ actorLabel: "Setup script", action: "password_link", entityType: "admin_user", entityId: user.id, summary: email });
    });
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
    console.log(`Works once, for 1 hour:\n${site}/admin/reset-password#${token}`);
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
