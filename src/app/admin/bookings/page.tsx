import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Button, ButtonLink, EmptyState, Input, Select, StatusBadge, TBody, TD, TH, THead, TR, Table, statusMeta } from "@/components/ui";
import { formatDate, formatDateRange, formatMoney } from "@/lib/format";
import { seesAllWork } from "@/server/admin/scope";
import { getAdminActor } from "@/server/admin/guard";
import { BOOKING_STATUSES, listBookings, listToursWithBookings, parseBookingFilters, type BookingFilters } from "@/server/admin/booking-admin";
import { bookingStatusAction } from "./actions";

export const metadata: Metadata = { title: "Group bookings" };

function href(base: string, f: Partial<BookingFilters>) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.status && f.status !== "all") p.set("status", f.status);
  if (f.tourId) p.set("tourId", f.tourId);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.assigned && f.assigned !== "all") p.set("assigned", f.assigned);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getAdminActor();
  const filters = parseBookingFilters(await searchParams);
  const [{ rows, total, page, pageCount, statusCounts }, tours] = await Promise.all([listBookings(actor, filters), listToursWithBookings(actor)]);
  const allCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const openCount = (statusCounts.pending ?? 0) + (statusCounts.contacted ?? 0);
  const chips: { key: BookingFilters["status"]; label: string; n: number }[] = [
    { key: "all", label: "All", n: allCount }, { key: "open", label: "Open", n: openCount },
    ...BOOKING_STATUSES.map((s) => ({ key: s, label: statusMeta("inquiry", s).label, n: statusCounts[s] ?? 0 })),
  ];
  return (
    <>
      <PageHeader title="Group tour bookings" description="Seat requests from the Upcoming Tours pages. A request holds no seats until you confirm it. Confirming checks the seats left and cannot overbook."
        actions={<ButtonLink href={href("/admin/bookings/export", filters)} variant="secondary" size="sm">Export CSV</ButtonLink>} />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {chips.map((c) => (
          <Link key={c.key} href={href("/admin/bookings", { ...filters, status: c.key, page: 1 })} aria-current={filters.status === c.key ? "true" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${filters.status === c.key ? "border-brand bg-brand-soft font-medium text-brand" : "border-border text-muted hover:text-foreground"}`}>
            {c.label} <span className="tabular-nums opacity-70">{c.n}</span>
          </Link>
        ))}
      </nav>
      <form method="get" action="/admin/bookings" className="mb-6 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
        <label className="text-sm font-medium">Search<Input name="q" defaultValue={filters.q} placeholder="Reference, name, phone or email" className="mt-1" /></label>
        <label className="text-sm font-medium">Tour
          <Select name="tourId" defaultValue={filters.tourId ?? ""} className="mt-1">
            <option value="">All tours</option>
            {tours.map((t) => <option key={t.id} value={t.id}>{t.title} · {formatDate(t.departureDate)}</option>)}
          </Select>
        </label>
        <label className="text-sm font-medium">Received from<Input name="from" type="date" defaultValue={filters.from ?? ""} className="mt-1" /></label>
        <label className="text-sm font-medium">Received until<Input name="to" type="date" defaultValue={filters.to ?? ""} className="mt-1" /></label>
        {seesAllWork(actor) && <label className="text-sm font-medium">Assigned
          <Select name="assigned" defaultValue={filters.assigned} className="mt-1"><option value="all">Anyone</option><option value="me">Me</option><option value="none">Nobody yet</option></Select>
        </label>}
        <div className="flex gap-2">{filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}<Button type="submit">Filter</Button><ButtonLink href="/admin/bookings" variant="secondary">Clear</ButtonLink></div>
      </form>

      {rows.length === 0 ? <EmptyState title="No bookings found" description={allCount === 0 ? "Seat requests from the Upcoming Tours pages will appear here." : "Try a different search or clear the filters."} /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} booking{total === 1 ? "" : "s"}</p>
          <Table caption="Group tour bookings">
            <THead><tr><TH>Reference</TH><TH>Customer</TH><TH>Tour</TH><TH>Seats</TH><TH className="text-right">Total</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD><Link href={`/admin/bookings/${r.id}`} className="font-medium text-brand hover:underline">{r.reference}</Link><div className="text-xs text-muted">{formatDate(r.createdAt.toISOString().slice(0, 10))}</div></TD>
                  <TD>{r.customerName}<div className="text-xs text-muted">{r.phone}</div></TD>
                  <TD><Link href={`/admin/tours/${r.tourId}`} className="hover:underline">{r.tourTitle}</Link><div className="text-xs text-muted">{formatDateRange(r.departureDate, r.returnDate)}</div></TD>
                  <TD className="tabular-nums">{r.seats}<div className="text-xs text-muted">{r.adults} adult{r.adults === 1 ? "" : "s"}{r.children ? `, ${r.children} child${r.children === 1 ? "" : "ren"}` : ""}</div></TD>
                  <TD className="text-right tabular-nums">{formatMoney(r.totalMinor, r.currencyCode.trim())}</TD>
                  <TD><StatusBadge kind="inquiry" status={r.status} /></TD>
                  <TD className="space-x-2 whitespace-nowrap text-right">
                    {(r.status === "pending" || r.status === "contacted") && (
                      <>
                        <ActionButton label="Confirm" variant="primary" confirm={`Confirm ${r.seats} seat${r.seats === 1 ? "" : "s"} for ${r.customerName}?`} action={bookingStatusAction.bind(null, r.id, "confirmed")} />
                        <ActionButton label="Cancel" variant="ghost" confirm="Cancel this booking request?" action={bookingStatusAction.bind(null, r.id, "cancelled")} />
                      </>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href("/admin/bookings", { ...filters, page: page - 1 })} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href("/admin/bookings", { ...filters, page: page + 1 })} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
