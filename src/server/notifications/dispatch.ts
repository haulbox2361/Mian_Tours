import "server-only";
import nodemailer from "nodemailer";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { notifications } from "@/db/schema";
import { isEmailTemplate, renderEmail, type EmailPayload } from "@/lib/email-templates";
import { getEmailConfig, type EmailConfig } from "./config";

export const MAX_ATTEMPTS = 5;
/** How long a claimed message stays "in flight" before another worker may pick it up (crash safety). */
const LEASE_MINUTES = 10;

export type OutgoingEmail = { to: string; subject: string; text: string; html: string };
export type EmailSender = (config: Extract<EmailConfig, { configured: true }>, mail: OutgoingEmail) => Promise<void>;

export const smtpSender: EmailSender = async (c, mail) => {
  const transport = nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.secure, requireTLS: c.requireTls,
    auth: c.user && c.password ? { user: c.user, pass: c.password } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: c.fromName ? { name: c.fromName, address: c.fromAddress } : c.fromAddress, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
  } finally {
    transport.close();
  }
};

export type DispatchResult = { claimed: number; sent: number; retrying: number; failed: number; skipped: number };

/** Error text kept for the admin: short, one line, and with anything that looks like a secret removed. */
export function safeError(err: unknown, config?: EmailConfig): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (config?.configured) for (const secret of [config.password, config.user]) if (secret && secret.length >= 3) msg = msg.split(secret).join("***");
  return msg.replace(/\s+/g, " ").slice(0, 300);
}

/**
 * Sends queued e-mails. Safe to run from several places at once (after a submission, a schedule, a button): each
 * message is claimed with FOR UPDATE SKIP LOCKED, so it is sent by exactly one worker. A failure is retried with
 * back-off up to MAX_ATTEMPTS times, then marked failed; a message that cannot be sent because delivery is not
 * configured is marked skipped (with the reason) rather than left waiting for days.
 */
export async function dispatchPendingEmails(opts: { limit?: number; ids?: string[]; sender?: EmailSender; env?: Record<string, string | undefined> } = {}): Promise<DispatchResult> {
  const result: DispatchResult = { claimed: 0, sent: 0, retrying: 0, failed: 0, skipped: 0 };
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const config = getEmailConfig(opts.env);
  const send = opts.sender ?? smtpSender;
  const idFilter = opts.ids?.length ? sql`and id in (${sql.join(opts.ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``;

  const claimed = await db.execute<typeof notifications.$inferSelect & { related_entity_id: string | null; template_key: string }>(sql`
    update notifications set attempts = attempts + 1, next_attempt_at = now() + make_interval(mins => ${LEASE_MINUTES}), updated_at = now()
    where id in (
      select id from notifications
      where channel = 'email' and status = 'pending' and next_attempt_at <= now() ${idFilter}
      order by next_attempt_at, created_at limit ${limit} for update skip locked
    )
    returning id, recipient, template_key, payload, attempts`);
  const rows = claimed as unknown as { id: string; recipient: string | null; template_key: string; payload: EmailPayload; attempts: number }[];
  result.claimed = rows.length;

  for (const row of rows) {
    const mark = (set: Partial<typeof notifications.$inferInsert>) =>
      db.update(notifications).set({ ...set, updatedAt: new Date() }).where(and(eq(notifications.id, row.id), eq(notifications.status, "pending")));
    if (!config.configured) { await mark({ status: "skipped", error: `Not sent: ${config.reason}` }); result.skipped++; continue; }
    if (!row.recipient || !isEmailTemplate(row.template_key)) { await mark({ status: "failed", error: "Not sent: missing recipient or unknown template." }); result.failed++; continue; }
    try {
      const mail = renderEmail(row.template_key, row.payload);
      await send(config, { to: row.recipient, ...mail });
      await mark({ status: "sent", sentAt: new Date(), error: null });
      result.sent++;
    } catch (err) {
      const error = safeError(err, config);
      if (row.attempts >= MAX_ATTEMPTS) { await mark({ status: "failed", error }); result.failed++; }
      else {
        // back-off: 2, 8, 18, 32 minutes
        await mark({ error, nextAttemptAt: new Date(Date.now() + row.attempts * row.attempts * 2 * 60_000) });
        result.retrying++;
      }
    }
  }
  return result;
}

/** Best-effort send right after a submission. Never throws: the durable queue is the safety net. */
export async function dispatchSoon(): Promise<void> {
  try { await dispatchPendingEmails({ limit: 10 }); } catch (err) { console.error("[notifications] immediate dispatch failed; queued messages will be retried", err); }
}

export async function pendingCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.channel, "email"), inArray(notifications.status, ["pending"])));
  return r?.n ?? 0;
}
