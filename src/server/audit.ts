import "server-only";
import { db } from "@/db/client";
import { auditLogs } from "@/db/schema";
import type { Actor } from "./admin/actor";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Executor = typeof db | Tx;

export async function writeAudit(
  ex: Executor,
  actor: Actor,
  e: { action: string; entityType: string; entityId?: string; summary?: string; changes?: Record<string, unknown> },
) {
  await ex.insert(auditLogs).values({
    actorId: actor.id, actorLabel: actor.label, action: e.action, entityType: e.entityType,
    entityId: e.entityId, summary: e.summary, changes: e.changes, ipAddress: actor.ip ?? null,
  });
}
