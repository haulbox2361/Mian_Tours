import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { hasPermission } from "@/lib/permissions";
import type { Actor } from "./actor";
import { seesAllWork } from "./scope";

type Rows<T> = T[];
const rows = async <T,>(q: ReturnType<typeof sql>): Promise<Rows<T>> => (await db.execute(q)) as unknown as Rows<T>;

export type DashboardData = {
  inquiries: null | { total: number; newCount: number; open: number; last30: number; byStatus: Record<string, number>; topDestinations: { name: string; n: number }[] };
  quotations: null | { byStatus: Record<string, number>; acceptedValue: { currency: string; totalMinor: number }[] };
  bookings: null | { pending: number; confirmed: number; confirmedSeats: number };
  tours: null | { upcoming: number; nextDepartures: { id: string; title: string; departureDate: string; totalSeats: number; confirmedSeats: number; status: string }[] };
  customers: null | { total: number };
  /** Last 6 calendar months, oldest first. */
  trend: null | { month: string; inquiries: number; bookings: number }[];
};

/** Statistics for the dashboard. Each block is only loaded when the person may read that area, so a role never sees numbers it cannot open. */
export async function getDashboard(actor: Actor): Promise<DashboardData> {
  const can = (p: string) => hasPermission(actor.permissions, p);
  const canInq = can("bookings:read"), canQuo = can("quotations:read"), canCus = can("customers:read"), canTour = can("tours:read");
  // Booking Staff: every figure about inquiries, quotations, bookings and customers counts only their own work.
  const all = seesAllWork(actor), me = actor.id ?? "00000000-0000-0000-0000-000000000000";
  const own = (alias: string) => (all ? sql`true` : sql`${sql.raw(alias)}.assigned_to = ${me}`);
  const ownInquiryId = (col: string) => (all ? sql`true` : sql`${sql.raw(col)} in (select id from custom_tour_inquiries where assigned_to = ${me})`);
  const [inq, quo, bok, tour, cus, trend] = await Promise.all([
    canInq ? (async () => {
      const [byStatus, [c], top] = await Promise.all([
        rows<{ status: string; n: number }>(sql`select status, count(*)::int as n from custom_tour_inquiries i where ${own("i")} group by status`),
        rows<{ last30: number }>(sql`select count(*)::int as last30 from custom_tour_inquiries i where ${own("i")} and created_at >= now() - interval '30 days'`),
        rows<{ name: string; n: number }>(sql`select destination_name_snapshot as name, count(*)::int as n from inquiry_destinations where ${ownInquiryId("inquiry_id")} group by 1 order by n desc, name limit 5`),
      ]);
      const map = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)]));
      const open = ["new_inquiry", "pending_review", "contacted", "quotation_sent"].reduce((a, s) => a + (map[s] ?? 0), 0);
      return { total: Object.values(map).reduce((a, b) => a + b, 0), newCount: map.new_inquiry ?? 0, open, last30: Number(c.last30), byStatus: map, topDestinations: top.map((t) => ({ name: t.name, n: Number(t.n) })) };
    })() : null,
    canQuo ? (async () => {
      const [byStatus, value] = await Promise.all([
        rows<{ status: string; n: number }>(sql`select status, count(*)::int as n from quotations where ${ownInquiryId("inquiry_id")} group by status`),
        rows<{ currency: string; total: string }>(sql`select currency_code as currency, sum(total_minor)::text as total from quotations where ${ownInquiryId("inquiry_id")} and status = 'accepted' group by 1 order by 1`),
      ]);
      return { byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])), acceptedValue: value.map((v) => ({ currency: v.currency.trim(), totalMinor: Number(v.total) })) };
    })() : null,
    canInq ? (async () => {
      const [r] = await rows<{ pending: number; confirmed: number; seats: number }>(sql`select
        count(*) filter (where status in ('pending','contacted'))::int as pending, count(*) filter (where status = 'confirmed')::int as confirmed,
        coalesce(sum(seats) filter (where status = 'confirmed'), 0)::int as seats from scheduled_tour_bookings b where ${own("b")}`);
      return { pending: Number(r.pending), confirmed: Number(r.confirmed), confirmedSeats: Number(r.seats) };
    })() : null,
    canTour ? (async () => {
      const list = await rows<{ id: string; title: string; departure_date: string; total_seats: number; confirmed: number; status: string }>(sql`
        select t.id, t.title, t.departure_date::text, t.total_seats, t.status,
          coalesce((select sum(b.seats) from scheduled_tour_bookings b where b.scheduled_tour_id = t.id and b.status = 'confirmed'), 0)::int as confirmed
        from scheduled_tours t where t.deleted_at is null and t.status not in ('draft','cancelled','completed') and t.departure_date >= current_date
        order by t.departure_date, t.title limit 5`);
      const [{ n }] = await rows<{ n: number }>(sql`select count(*)::int as n from scheduled_tours where deleted_at is null and status not in ('draft','cancelled','completed') and departure_date >= current_date`);
      return { upcoming: Number(n), nextDepartures: list.map((t) => ({ id: t.id, title: t.title, departureDate: t.departure_date, totalSeats: Number(t.total_seats), confirmedSeats: Number(t.confirmed), status: t.status })) };
    })() : null,
    canCus ? rows<{ n: number }>(sql`select count(*)::int as n from customers c where ${all ? sql`true` : sql`exists (select 1 from custom_tour_inquiries i where i.customer_id = c.id and ${own("i")}) or exists (select 1 from scheduled_tour_bookings b where b.customer_id = c.id and ${own("b")})`}`).then(([r]) => ({ total: Number(r.n) })) : null,
    canInq ? rows<{ month: string; inquiries: number; bookings: number }>(sql`
      select to_char(m, 'YYYY-MM') as month,
        (select count(*) from custom_tour_inquiries i where i.created_at >= m and i.created_at < m + interval '1 month' and ${own("i")})::int as inquiries,
        (select count(*) from scheduled_tour_bookings b where b.created_at >= m and b.created_at < m + interval '1 month' and ${own("b")})::int as bookings
      from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m order by m`)
      .then((r) => r.map((x) => ({ month: x.month, inquiries: Number(x.inquiries), bookings: Number(x.bookings) }))) : null,
  ]);
  return { inquiries: inq, quotations: quo, bookings: bok, tours: tour, customers: cus, trend };
}
