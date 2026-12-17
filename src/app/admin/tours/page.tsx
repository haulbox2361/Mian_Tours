import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, StatusBadge, TBody, TD, TH, THead, TR, Table, statusMeta } from "@/components/ui";
import { formatDateRange, formatMoney, titleCase } from "@/lib/format";
import { TOUR_STATUSES, effectiveTourStatus } from "@/lib/tour-status";
import { getAdminActor } from "@/server/admin/guard";
import { listToursAdmin } from "@/server/admin/tours";
import { listDestinationOptions } from "@/server/admin/lookups";
import { getSiteSettings } from "@/server/public/settings";

export const metadata: Metadata = { title: "Upcoming tours" };
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ToursPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const status = (TOUR_STATUSES as readonly string[]).includes(one(sp.status)) ? one(sp.status) : "all";
  const actor = await getAdminActor();
  const [all, destinations, settings] = await Promise.all([listToursAdmin(actor, { q }), listDestinationOptions(), getSiteSettings()]);
  const destName = new Map(destinations.map((d) => [d.id, d.name]));
  const withStatus = all.map((t) => ({ ...t, effective: effectiveTourStatus(t.status, t.totalSeats, t.consumedSeats, settings.almostFullThresholdPercent) }));
  const counts = new Map<string, number>();
  for (const t of withStatus) counts.set(t.effective, (counts.get(t.effective) ?? 0) + 1);
  const rows = status === "all" ? withStatus : withStatus.filter((t) => t.effective === status);
  const href = (s: string) => `/admin/tours?${new URLSearchParams({ ...(q ? { q } : {}), ...(s !== "all" ? { status: s } : {}) })}`;

  return (
    <>
      <PageHeader title="Upcoming tours" description="Scheduled group departures. Draft tours are only visible here. Seats left are worked out from confirmed bookings, never typed in."
        actions={<WriteOnly><ButtonLink href="/admin/tours/new" size="sm">Add tour</ButtonLink></WriteOnly>} />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[["all", "All", withStatus.length] as const, ...TOUR_STATUSES.map((s) => [s, statusMeta("tour", s).label, counts.get(s) ?? 0] as const)].map(([key, label, n]) => (
          <Link key={key} href={href(key)} aria-current={status === key ? "true" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${status === key ? "border-brand bg-brand-soft font-medium text-brand" : "border-border text-muted hover:text-foreground"}`}>
            {label} <span className="tabular-nums opacity-70">{n}</span>
          </Link>
        ))}
      </nav>
      <form method="get" action="/admin/tours" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        {status !== "all" && <input type="hidden" name="status" value={status} />}
        <label className="min-w-64 flex-1 text-sm font-medium">Search by title<Input name="q" defaultValue={q} className="mt-1" /></label>
        <Button type="submit">Search</Button>
        {q && <ButtonLink href={href("all").replace(/q=[^&]*&?/, "")} variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No tours found" description={all.length === 0 && !q ? "Add your first scheduled tour to show it on the Upcoming Tours page." : "Try a different search or status."} /> : (
        <Table caption="Upcoming tours">
          <THead><tr><TH>Tour</TH><TH>Dates</TH><TH className="text-right">Price</TH><TH>Seats</TH><TH>Status</TH><TH>Requests</TH></tr></THead>
          <TBody>
            {rows.map((t) => (
              <TR key={t.id}>
                <TD><Link href={`/admin/tours/${t.id}`} className="font-medium text-brand hover:underline">{t.title}</Link>
                  <div className="text-xs text-muted">{destName.get(t.destinationId) ?? "—"} · {titleCase(t.tourType)}{t.isFeatured ? " · Featured" : ""}</div></TD>
                <TD>{formatDateRange(t.departureDate, t.returnDate)}<div className="text-xs text-muted">{t.durationDays} day{t.durationDays === 1 ? "" : "s"}</div></TD>
                <TD className="text-right tabular-nums">{formatMoney(t.pricePerPersonMinor, t.currencyCode.trim())}</TD>
                <TD className="tabular-nums">{t.consumedSeats} / {t.totalSeats}<div className="text-xs text-muted">{t.remainingSeats} left</div></TD>
                <TD><div className="flex flex-wrap gap-1"><StatusBadge kind="tour" status={t.effective} /><Badge tone={t.isPublished ? "success" : "neutral"}>{t.isPublished ? "Published" : "Hidden"}</Badge></div></TD>
                <TD>{t.openRequests > 0 ? <Link href={`/admin/bookings?tourId=${t.id}&status=open`} className="text-brand hover:underline">{t.openRequests} open</Link> : <span className="text-muted">—</span>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
