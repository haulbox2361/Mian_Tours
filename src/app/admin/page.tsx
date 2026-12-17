import type { Metadata } from "next";
import Link from "next/link";
import { HorizontalBars, MonthlyBars } from "@/components/admin/bar-chart";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, StatusBadge, statusMeta } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { INQUIRY_STATUSES } from "@/lib/inquiry-status";
import { getDashboard } from "@/server/admin/dashboard";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Dashboard" };
const card = "rounded-lg border border-border bg-surface p-5";

function Stat({ label, value, href, note }: { label: string; value: number | string; href?: string; note?: string }) {
  const body = (<><p className="text-sm text-muted">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>{note && <p className="mt-1 text-xs text-muted">{note}</p>}</>);
  return href ? <Link href={href} className={`${card} block hover:border-brand`}>{body}</Link> : <div className={card}>{body}</div>;
}

export default async function DashboardPage() {
  const d = await getDashboard(await getAdminActor());
  const nothing = !d.inquiries && !d.quotations && !d.bookings && !d.tours && !d.customers;
  return (
    <>
      <PageHeader title="Dashboard" description="What needs attention now. Open the numbers to see the records behind them." />
      {nothing && <p className={card}>Your role has no dashboard figures. Use the menu to open the areas you can manage.</p>}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {d.inquiries && <Stat label="New custom inquiries" value={d.inquiries.newCount} href="/admin/inquiries?status=new_inquiry" note={`${d.inquiries.open} open in total`} />}
        {d.bookings && <Stat label="Group requests waiting" value={d.bookings.pending} href="/admin/bookings?status=open" note={`${d.bookings.confirmedSeats} seats confirmed`} />}
        {d.quotations && <Stat label="Quotations sent, awaiting answer" value={d.quotations.byStatus.sent ?? 0} href="/admin/quotations?status=sent" note={`${d.quotations.byStatus.draft ?? 0} drafts`} />}
        {d.tours && <Stat label="Upcoming tours on sale" value={d.tours.upcoming} href="/admin/tours" />}
        {d.inquiries && <Stat label="Inquiries, last 30 days" value={d.inquiries.last30} />}
        {d.customers && <Stat label="Customers" value={d.customers.total} href="/admin/customers" />}
        {d.quotations && (
          <div className={card}><p className="text-sm text-muted">Accepted quotations</p>
            {d.quotations.acceptedValue.length === 0 ? <p className="mt-1 text-2xl font-semibold">0</p> : d.quotations.acceptedValue.map((v) => <p key={v.currency} className="mt-1 text-lg font-semibold tabular-nums">{formatMoney(v.totalMinor, v.currency)}</p>)}
            <p className="mt-1 text-xs text-muted">{d.quotations.byStatus.accepted ?? 0} accepted</p>
          </div>
        )}
        {d.bookings && <Stat label="Group bookings confirmed" value={d.bookings.confirmed} href="/admin/bookings?status=confirmed" />}
      </div>

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        {d.trend && <section aria-labelledby="trend-h" className={card}><h2 id="trend-h" className="mb-4 text-lg font-semibold">Requests, last 6 months</h2><MonthlyBars data={d.trend} label="Requests per month for the last six months" /></section>}
        {d.inquiries && (
          <section aria-labelledby="status-h" className={card}><h2 id="status-h" className="mb-4 text-lg font-semibold">Custom inquiries by status</h2>
            <HorizontalBars label="Custom inquiries by status" items={INQUIRY_STATUSES.map((s) => ({ label: statusMeta("inquiry", s).label, value: d.inquiries!.byStatus[s] ?? 0 }))} />
          </section>
        )}
        {d.inquiries && d.inquiries.topDestinations.length > 0 && (
          <section aria-labelledby="top-h" className={card}><h2 id="top-h" className="mb-4 text-lg font-semibold">Most requested destinations</h2>
            <HorizontalBars label="Most requested destinations" items={d.inquiries.topDestinations.map((t) => ({ label: t.name, value: t.n }))} />
          </section>
        )}
        {d.tours && (
          <section aria-labelledby="dep-h" className={card}><h2 id="dep-h" className="mb-4 text-lg font-semibold">Next departures</h2>
            {d.tours.nextDepartures.length === 0 ? <p className="text-sm text-muted">No upcoming tours on sale.</p> : (
              <ul className="divide-y divide-border">
                {d.tours.nextDepartures.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0"><Link href={`/admin/tours/${t.id}`} className="font-medium text-brand hover:underline">{t.title}</Link><div className="text-xs text-muted">{formatDate(t.departureDate)}</div></div>
                    <div className="flex items-center gap-2"><span className="tabular-nums text-muted">{t.confirmedSeats}/{t.totalSeats} seats</span><StatusBadge kind="tour" status={t.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {d.quotations && <p className="text-xs text-muted"><Badge>Note</Badge> Figures count every record in the system, including any sample records not yet removed.</p>}
    </>
  );
}
