import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { MessageActionButton } from "@/components/admin/test-email-button";
import { Badge, EmptyState, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";
import { getNotificationsOverview, parseNotificationFilters } from "@/server/admin/notifications-admin";
import { processQueueAction, retryNotificationAction, sendTestEmailAction } from "./actions";

export const metadata: Metadata = { title: "E-mail notifications" };

const TEMPLATE_LABEL: Record<string, string> = {
  staff_new_inquiry: "New trip inquiry (staff)", staff_new_group_booking: "New seat request (staff)",
  customer_inquiry_received: "Receipt: trip inquiry", customer_booking_received: "Receipt: seat request", test_email: "Test e-mail",
};
const TONE = { sent: "success", pending: "neutral", failed: "danger", skipped: "warning" } as const;
const stamp = (d: Date) => d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
const href = (status: string | null, page = 1) => { const p = new URLSearchParams(); if (status) p.set("status", status); if (page > 1) p.set("page", String(page)); const q = p.toString(); return q ? `/admin/notifications?${q}` : "/admin/notifications"; };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseNotificationFilters(await searchParams);
  const { delivery: d, counts, rows, total, page, pageCount } = await getNotificationsOverview(await getAdminActor(), f);
  return (
    <>
      <PageHeader title="E-mail notifications" description="Alerts to your team about new requests, and receipts to customers who gave an email address. WhatsApp messages are always sent by a person, from the inquiry or booking page." />

      <section aria-label="Delivery status" className="mb-6 rounded-lg border border-border bg-surface p-5">
        <h2 className="text-base font-semibold">Status</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Switched on in Company Settings</dt><dd className="font-medium">{d.enabled ? "Yes" : "No: nothing is queued or sent"}</dd></div>
          <div><dt className="text-muted">Server e-mail delivery</dt><dd className="font-medium">{d.deliveryConfigured ? `Ready (sending from ${d.fromAddress})` : "Not set up"}</dd></div>
          <div><dt className="text-muted">Team alerts go to</dt><dd className="font-medium">{d.staffRecipient ?? "No address yet: add one in Company Settings"}</dd></div>
          <div><dt className="text-muted">Customer receipts</dt><dd className="font-medium">{d.customerConfirmations ? "On (only when the customer gave an email)" : "Off"}</dd></div>
        </dl>
        {!d.deliveryConfigured && (
          <p className="mt-4 rounded-md bg-warning-soft px-3 py-2 text-sm">
            {d.reason} Set these on the server, then restart: <code>EMAIL_PROVIDER=smtp</code>, <code>SMTP_HOST</code>, <code>EMAIL_FROM_ADDRESS</code> (and <code>SMTP_USER</code> / <code>SMTP_PASSWORD</code> if your provider needs a login). See ENVIRONMENT_VARIABLES.md.
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <MessageActionButton action={sendTestEmailAction} label="Send a test e-mail to me" variant="primary" />
          <MessageActionButton action={processQueueAction} label="Send waiting messages now" />
          <Link href="/admin/settings" className="text-sm text-brand hover:underline">Company settings</Link>
        </div>
      </section>

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2 text-sm">
        {([null, "pending", "sent", "failed", "skipped"] as const).map((s) => (
          <Link key={s ?? "all"} href={href(s)} aria-current={f.status === s ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${f.status === s ? "border-brand bg-brand-soft text-brand" : "border-border text-muted hover:bg-surface-alt"}`}>
            {s === null ? "All" : `${s[0].toUpperCase()}${s.slice(1)} (${counts[s]})`}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? <EmptyState title="No messages yet" description="Messages appear here after a customer sends a request while notifications are switched on." /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} message{total === 1 ? "" : "s"}</p>
          <Table caption="E-mail notifications">
            <THead><tr><TH>Queued</TH><TH>Message</TH><TH>To</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-xs text-muted">{stamp(r.createdAt)}</TD>
                  <TD><div className="font-medium">{TEMPLATE_LABEL[r.templateKey] ?? r.templateKey}</div>{r.reference && <div className="text-xs text-muted">{r.reference}</div>}</TD>
                  <TD className="text-sm">{r.recipient}</TD>
                  <TD>
                    <Badge tone={TONE[r.status as keyof typeof TONE] ?? "neutral"}>{r.status}</Badge>
                    {r.attempts > 0 && r.status !== "sent" && <span className="ml-2 text-xs text-muted">{r.attempts} attempt{r.attempts === 1 ? "" : "s"}</span>}
                    {r.error && <div className="mt-1 max-w-xs break-words text-xs text-danger">{r.error}</div>}
                  </TD>
                  <TD>{(r.status === "failed" || r.status === "skipped") && <ActionButton label="Retry" action={retryNotificationAction.bind(null, r.id)} />}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href(f.status, page - 1)} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href(f.status, page + 1)} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
