import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button, ButtonLink, EmptyState, Input, Select, StatusBadge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listQuotations } from "@/server/admin/quotations";

export const metadata: Metadata = { title: "Quotations" };
const STATUSES = ["draft", "sent", "accepted", "rejected", "expired"] as const;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function href(q: string, status: string, page: number) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (status) p.set("status", status);
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `/admin/quotations?${s}` : "/admin/quotations";
}

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getAdminActor();
  const sp = await searchParams;
  const q = first(sp.q).slice(0, 100), status = first(sp.status), pageNo = Number.parseInt(first(sp.page), 10) || 1;
  const { rows, total, page, pageCount } = await listQuotations(actor, { q, status, page: pageNo });
  const filtered = Boolean(q || status);
  return (
    <>
      <PageHeader title="Quotations" description="Final offers prepared for custom-tour customers. Create a quotation from an inquiry; it starts from the customer's estimate and staff finish the pricing." />
      <form method="get" action="/admin/quotations" className="mb-6 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <label className="text-sm font-medium">Search<Input name="q" defaultValue={q} placeholder="Quotation or inquiry reference, customer name" className="mt-1" /></label>
        <label className="text-sm font-medium">Status
          <Select name="status" defaultValue={status} className="mt-1"><option value="">All</option>{STATUSES.map((s) => <option key={s} value={s}>{s === "rejected" ? "Declined" : s[0].toUpperCase() + s.slice(1)}</option>)}</Select>
        </label>
        <div className="flex gap-2"><Button type="submit">Filter</Button><ButtonLink href="/admin/quotations" variant="secondary">Clear</ButtonLink></div>
      </form>
      {rows.length === 0 ? <EmptyState title="No quotations found" description={filtered ? "Try a different search or clear the filters." : "Open a custom inquiry and choose “Create quotation” to prepare the first one."} /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} quotation{total === 1 ? "" : "s"}</p>
          <Table caption="Quotations">
            <THead><tr><TH>Quotation</TH><TH>Customer</TH><TH>Inquiry</TH><TH>Valid until</TH><TH className="text-right">Total</TH><TH>Status</TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD><Link href={`/admin/quotations/${r.id}`} className="font-medium text-brand hover:underline">{r.reference}</Link><div className="text-xs text-muted">Version {r.version}</div></TD>
                  <TD>{r.customerName}</TD>
                  <TD><Link href={`/admin/inquiries/${r.inquiryId}`} className="text-brand hover:underline">{r.inquiryReference}</Link></TD>
                  <TD>{r.validUntil ? formatDate(r.validUntil) : "—"}</TD>
                  <TD className="text-right tabular-nums">{formatMoney(r.totalMinor, r.currencyCode)}</TD>
                  <TD><StatusBadge kind="quotation" status={r.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href(q, status, page - 1)} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href(q, status, page + 1)} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
