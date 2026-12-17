import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button, ButtonLink, EmptyState, Input, Select, StatusBadge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatDateRange, formatMoney } from "@/lib/format";
import { INQUIRY_STATUSES, OPEN_INQUIRY_STATUSES } from "@/lib/inquiry-status";
import { seesAllWork } from "@/server/admin/scope";
import { getAdminActor } from "@/server/admin/guard";
import { listInquiries, parseInquiryFilters, type InquiryFilters } from "@/server/admin/inquiry-admin";
import { statusMeta } from "@/components/ui";

export const metadata: Metadata = { title: "Custom inquiries" };

function href(base: string, f: Partial<InquiryFilters>) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.status && f.status !== "all") p.set("status", f.status);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.assigned && f.assigned !== "all") p.set("assigned", f.assigned);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

export default async function InquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getAdminActor();
  const filters = parseInquiryFilters(await searchParams);
  const { rows, total, page, pageCount, statusCounts } = await listInquiries(actor, filters);
  const openCount = OPEN_INQUIRY_STATUSES.reduce((n, s) => n + (statusCounts[s] ?? 0), 0);
  const allCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const chips: { key: InquiryFilters["status"]; label: string; n: number }[] = [
    { key: "all", label: "All", n: allCount }, { key: "open", label: "Open", n: openCount },
    ...INQUIRY_STATUSES.map((s) => ({ key: s, label: statusMeta("inquiry", s).label, n: statusCounts[s] ?? 0 })),
  ];
  return (
    <>
      <PageHeader title="Custom tour inquiries" description="Inquiries from the Plan Your Trip tool. Open one to review the customer's choices, contact them, add notes, change its status and prepare a quotation."
        actions={<ButtonLink href={href("/admin/inquiries/export", filters)} variant="secondary" size="sm">Export CSV</ButtonLink>} />

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {chips.map((c) => (
          <Link key={c.key} href={href("/admin/inquiries", { ...filters, status: c.key, page: 1 })} aria-current={filters.status === c.key ? "true" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${filters.status === c.key ? "border-brand bg-brand-soft font-medium text-brand" : "border-border text-muted hover:text-foreground"}`}>
            {c.label} <span className="tabular-nums opacity-70">{c.n}</span>
          </Link>
        ))}
      </nav>

      <form method="get" action="/admin/inquiries" className="mb-6 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
        <label className="text-sm font-medium">Search<Input name="q" defaultValue={filters.q} placeholder="Reference, name, phone or email" className="mt-1" /></label>
        <label className="text-sm font-medium">Status
          <Select name="status" defaultValue={filters.status} className="mt-1">
            <option value="all">All</option><option value="open">Open</option>
            {INQUIRY_STATUSES.map((s) => <option key={s} value={s}>{statusMeta("inquiry", s).label}</option>)}
          </Select>
        </label>
        <label className="text-sm font-medium">Received from<Input name="from" type="date" defaultValue={filters.from ?? ""} className="mt-1" /></label>
        <label className="text-sm font-medium">Received until<Input name="to" type="date" defaultValue={filters.to ?? ""} className="mt-1" /></label>
        {seesAllWork(actor) && <label className="text-sm font-medium">Assigned
          <Select name="assigned" defaultValue={filters.assigned} className="mt-1"><option value="all">Anyone</option><option value="me">Me</option><option value="none">Nobody yet</option></Select>
        </label>}
        <div className="flex gap-2"><Button type="submit">Filter</Button><ButtonLink href="/admin/inquiries" variant="secondary">Clear</ButtonLink></div>
      </form>

      {rows.length === 0 ? <EmptyState title="No inquiries found" description={total === 0 && allCount === 0 ? "Inquiries sent from the trip planner will appear here." : "Try a different search or clear the filters."} /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} inquir{total === 1 ? "y" : "ies"}</p>
          <Table caption="Custom tour inquiries">
            <THead><tr><TH>Reference</TH><TH>Customer</TH><TH>Trip</TH><TH>Travellers</TH><TH className="text-right">Estimate</TH><TH>Status</TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD><Link href={`/admin/inquiries/${r.id}`} className="font-medium text-brand hover:underline">{r.reference}</Link><div className="text-xs text-muted">{formatDate(r.createdAt.toISOString().slice(0, 10))}</div></TD>
                  <TD>{r.customerName}<div className="text-xs text-muted">{r.phone}</div></TD>
                  <TD>{r.places ?? "—"}<div className="text-xs text-muted">{r.departureCity} · {formatDateRange(r.departureDate, r.returnDate)}</div></TD>
                  <TD>{r.adults + r.children}<div className="text-xs text-muted">{r.adults} adult{r.adults === 1 ? "" : "s"}{r.children ? `, ${r.children} child${r.children === 1 ? "" : "ren"}` : ""}</div></TD>
                  <TD className="text-right tabular-nums">{r.estimatedTotalMinor === null ? "—" : formatMoney(r.estimatedTotalMinor, r.currencyCode)}</TD>
                  <TD><StatusBadge kind="inquiry" status={r.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href("/admin/inquiries", { ...filters, page: page - 1 })} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href("/admin/inquiries", { ...filters, page: page + 1 })} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
