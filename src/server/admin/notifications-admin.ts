import "server-only";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { adminUsers, companySettings, notifications } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { getEmailConfig } from "../notifications/config";
import { dispatchPendingEmails, type DispatchResult, type EmailSender } from "../notifications/dispatch";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";

export const NOTIFICATION_PAGE_SIZE = 30;
const STATUSES = ["pending", "sent", "failed", "skipped"] as const;

const filterSchema = z.object({
  status: z.enum(STATUSES).nullish().catch(null).transform((v) => v ?? null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type NotificationFilters = z.output<typeof filterSchema>;
export function parseNotificationFilters(sp: Record<string, string | string[] | undefined>): NotificationFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  return filterSchema.parse({ status: one("status"), page: one("page") });
}

/** Hides most of an address in the list ("al***@example.com"); the full address is only needed to send. */
export const maskEmail = (e: string | null) => (e ? e.replace(/^(.{1,2})[^@]*(@.*)$/, "$1***$2") : "—");

/** What is switched on and what the server can actually do. Never returns a secret value, only names of missing variables. */
export async function getDeliveryStatus() {
  const [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const config = getEmailConfig();
  const recipient = s?.staffNotificationEmail || s?.businessEmail || null;
  return {
    enabled: Boolean(s?.emailNotificationsEnabled),
    customerConfirmations: s?.customerEmailConfirmations ?? true,
    staffRecipient: recipient,
    deliveryConfigured: config.configured,
    missing: config.configured ? [] : config.missing,
    reason: config.configured ? null : config.reason,
    fromAddress: config.configured ? config.fromAddress : null,
  };
}

export async function getNotificationsOverview(actor: Actor, f: NotificationFilters) {
  requirePermission(actor, "notifications:read");
  const base = eq(notifications.channel, "email");
  const where = f.status ? and(base, eq(notifications.status, f.status)) : base;
  const [{ total }] = await db.select({ total: count() }).from(notifications).where(where);
  const counts = await db.select({ status: notifications.status, n: count() }).from(notifications).where(base).groupBy(notifications.status);
  const rows = await db.select({
    id: notifications.id, createdAt: notifications.createdAt, templateKey: notifications.templateKey, recipient: notifications.recipient,
    status: notifications.status, attempts: notifications.attempts, error: notifications.error, sentAt: notifications.sentAt,
    reference: sql<string | null>`${notifications.payload}->>'reference'`,
  }).from(notifications).where(where).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(NOTIFICATION_PAGE_SIZE).offset((f.page - 1) * NOTIFICATION_PAGE_SIZE);
  return {
    delivery: await getDeliveryStatus(),
    counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c.status === s)?.n ?? 0])) as Record<(typeof STATUSES)[number], number>,
    rows: rows.map((r) => ({ ...r, recipient: maskEmail(r.recipient) })),
    total, page: f.page, pageCount: Math.max(1, Math.ceil(total / NOTIFICATION_PAGE_SIZE)),
  };
}

/** Sends one real message to the signed-in person's own address, so a Super Admin can prove delivery works. */
export async function sendTestEmail(actor: Actor, sender?: EmailSender): Promise<{ message: string }> {
  requirePermission(actor, "notifications:write");
  const config = getEmailConfig();
  if (!config.configured) throw new AppError(`E-mail delivery is not set up on the server. ${config.reason}`, "VALIDATION");
  if (!actor.id) throw new AppError("Only a signed-in staff account can send a test.", "FORBIDDEN");
  const [me] = await db.select({ email: adminUsers.email }).from(adminUsers).where(eq(adminUsers.id, actor.id)).limit(1);
  if (!me) throw new AppError("Your account could not be found.", "NOT_FOUND");
  const [s] = await db.select({ companyName: companySettings.companyName }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const [row] = await db.insert(notifications).values({
    channel: "email", recipient: me.email, templateKey: "test_email", payload: { companyName: s?.companyName ?? "Mian Tours & Travels" },
  }).returning({ id: notifications.id });
  await dispatchPendingEmails({ ids: [row.id], sender });
  const [after] = await db.select({ status: notifications.status, error: notifications.error }).from(notifications).where(eq(notifications.id, row.id));
  await writeAudit(db, actor, { action: "notification.test", entityType: "notification", entityId: row.id, summary: `Test e-mail ${after?.status === "sent" ? "sent" : "failed"}`, changes: { status: after?.status } });
  if (after?.status !== "sent") throw new AppError(`The test e-mail could not be sent. ${after?.error ?? ""}`.trim(), "CONFLICT");
  return { message: `Test e-mail sent to ${me.email}. Check that inbox (and spam).` };
}

/** Puts a failed or skipped message back in the queue, e.g. after fixing the server's e-mail settings. */
export async function retryNotification(actor: Actor, id: string): Promise<void> {
  requirePermission(actor, "notifications:write");
  const done = await db.transaction(async (tx) => {
    const [row] = await tx.update(notifications)
      .set({ status: "pending", attempts: 0, error: null, nextAttemptAt: new Date(), updatedAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.channel, "email"), inArray(notifications.status, ["failed", "skipped"])))
      .returning({ id: notifications.id, templateKey: notifications.templateKey });
    if (row) await writeAudit(tx, actor, { action: "notification.retry", entityType: "notification", entityId: id, summary: `Re-queued ${row.templateKey} e-mail` });
    return Boolean(row);
  });
  if (!done) throw new AppError("Only failed or skipped messages can be retried.", "CONFLICT");
}

export async function processQueueNow(actor: Actor, sender?: EmailSender): Promise<DispatchResult> {
  requirePermission(actor, "notifications:write");
  const result = await dispatchPendingEmails({ limit: 50, sender });
  await writeAudit(db, actor, { action: "notification.process", entityType: "notification", summary: `Processed e-mail queue: ${result.sent} sent, ${result.failed} failed, ${result.skipped} skipped`, changes: { ...result } });
  return result;
}
