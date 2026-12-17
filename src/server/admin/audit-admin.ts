import "server-only";
import { and, count, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { auditLogs } from "@/db/schema";
import { requirePermission, type Actor } from "./actor";
import { escapeLikeText, isoDate } from "./_shared";

export const AUDIT_PAGE_SIZE = 50;

const filterSchema = z.object({
  q: z.string().trim().max(100).catch("").default(""),
  entityType: z.string().trim().max(60).catch("").default(""),
  from: isoDate.nullish().catch(null).transform((v) => v ?? null),
  to: isoDate.nullish().catch(null).transform((v) => v ?? null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type AuditFilters = z.output<typeof filterSchema>;
export function parseAuditFilters(sp: Record<string, string | string[] | undefined>): AuditFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  return filterSchema.parse({ q: one("q"), entityType: one("entityType"), from: one("from"), to: one("to"), page: one("page") });
}

/** Read-only history of every admin change. Only people holding "audit:read" (Super Admin) can open it. */
export async function listAuditLogs(actor: Actor, f: AuditFilters) {
  requirePermission(actor, "audit:read");
  const c: (SQL | undefined)[] = [];
  if (f.q) {
    const like = `%${escapeLikeText(f.q)}%`;
    c.push(or(ilike(auditLogs.summary, like), ilike(auditLogs.action, like), ilike(auditLogs.actorLabel, like), ilike(auditLogs.entityId, like)));
  }
  if (f.entityType) c.push(eq(auditLogs.entityType, f.entityType));
  if (f.from) c.push(gte(auditLogs.createdAt, sql`${f.from}::date`));
  if (f.to) c.push(lt(auditLogs.createdAt, sql`(${f.to}::date + 1)`));
  const where = and(...c);
  const [{ total }] = await db.select({ total: count() }).from(auditLogs).where(where);
  const rows = await db.select({
    id: auditLogs.id, createdAt: auditLogs.createdAt, actorLabel: auditLogs.actorLabel, action: auditLogs.action, entityType: auditLogs.entityType,
    entityId: auditLogs.entityId, summary: auditLogs.summary, changes: auditLogs.changes, ip: sql<string | null>`host(${auditLogs.ipAddress})`,
  }).from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(AUDIT_PAGE_SIZE).offset((f.page - 1) * AUDIT_PAGE_SIZE);
  const types = await db.selectDistinct({ t: auditLogs.entityType }).from(auditLogs).orderBy(auditLogs.entityType);
  return { rows, total, page: f.page, pageCount: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)), entityTypes: types.map((t) => t.t) };
}
