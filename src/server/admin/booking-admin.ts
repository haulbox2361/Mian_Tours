import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { auditLogs, customers, internalNotes, scheduledTourBookings, scheduledTours } from "@/db/schema";
import { toCsv } from "@/lib/admin-form";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { assignedFilter, bookingScope } from "./scope";
import { escapeLikeText, isUuid, isoDate } from "./_shared";

export const BOOKING_PAGE_SIZE = 25;
export const BOOKING_EXPORT_LIMIT = 5000;
export const BOOKING_STATUSES = ["pending", "contacted", "confirmed", "cancelled", "completed"] as const;

const filterSchema = z.object({
  q: z.string().trim().max(100).catch("").default(""),
  status: z.enum([...BOOKING_STATUSES, "open", "all"]).catch("all").default("all"),
  tourId: z.string().uuid().nullish().catch(null).transform((v) => v ?? null),
  from: isoDate.nullish().catch(null).transform((v) => v ?? null),
  to: isoDate.nullish().catch(null).transform((v) => v ?? null),
  assigned: z.enum(["all", "me", "none"]).catch("all").default("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type BookingFilters = z.output<typeof filterSchema>;

/** Reads filters from URL search params. Anything invalid falls back to "no filter" instead of failing the page. */
export function parseBookingFilters(sp: Record<string, string | string[] | undefined>): BookingFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  return filterSchema.parse({ q: one("q"), status: one("status"), assigned: one("assigned"), tourId: one("tourId") || null, from: one("from"), to: one("to"), page: one("page") });
}

function whereFor(f: BookingFilters, actor: Actor): SQL | undefined {
  const c: (SQL | undefined)[] = [bookingScope(actor), assignedFilter(scheduledTourBookings.assignedTo, f.assigned, actor)];
  if (f.q) {
    const like = `%${escapeLikeText(f.q)}%`;
    const digits = f.q.replace(/\D/g, "");
    c.push(or(
      ilike(scheduledTourBookings.reference, like), ilike(customers.fullName, like), ilike(customers.email, like), ilike(customers.phone, like),
      digits.length >= 3 && /^[\d\s()+.-]+$/.test(f.q) ? ilike(customers.phoneNormalized, `%${digits.replace(/^0+/, "")}%`) : undefined,
    ));
  }
  if (f.status === "open") c.push(or(eq(scheduledTourBookings.status, "pending"), eq(scheduledTourBookings.status, "contacted")));
  else if (f.status !== "all") c.push(eq(scheduledTourBookings.status, f.status));
  if (f.tourId) c.push(eq(scheduledTourBookings.scheduledTourId, f.tourId));
  if (f.from) c.push(gte(scheduledTourBookings.createdAt, sql`${f.from}::date`));
  if (f.to) c.push(lt(scheduledTourBookings.createdAt, sql`(${f.to}::date + 1)`));
  return and(...c);
}

const listColumns = {
  id: scheduledTourBookings.id, reference: scheduledTourBookings.reference, status: scheduledTourBookings.status,
  createdAt: scheduledTourBookings.createdAt, seats: scheduledTourBookings.seats, adults: scheduledTourBookings.adults,
  children: scheduledTourBookings.children, totalMinor: scheduledTourBookings.totalMinor, currencyCode: scheduledTourBookings.currencyCode,
  tourId: scheduledTours.id, tourTitle: scheduledTours.title, departureDate: scheduledTours.departureDate, returnDate: scheduledTours.returnDate,
  customerId: customers.id, customerName: customers.fullName, phone: customers.phone, whatsappNumber: customers.whatsappNumber, email: customers.email,
};

const joined = () => db.select(listColumns).from(scheduledTourBookings)
  .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId))
  .innerJoin(scheduledTours, eq(scheduledTours.id, scheduledTourBookings.scheduledTourId));

export async function listBookings(actor: Actor, filters: BookingFilters) {
  requirePermission(actor, "bookings:read");
  const where = whereFor(filters, actor);
  // Status chips count within the chosen tour (so "Pending 3" matches what the tour shows), but ignore the status filter itself.
  const chipWhere = and(bookingScope(actor), filters.tourId ? eq(scheduledTourBookings.scheduledTourId, filters.tourId) : undefined);
  const [rows, [{ total }], statusRows] = await Promise.all([
    joined().where(where).orderBy(desc(scheduledTourBookings.createdAt), desc(scheduledTourBookings.id)).limit(BOOKING_PAGE_SIZE).offset((filters.page - 1) * BOOKING_PAGE_SIZE),
    db.select({ total: count() }).from(scheduledTourBookings)
      .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId)).where(where),
    db.select({ status: scheduledTourBookings.status, n: count() }).from(scheduledTourBookings).where(chipWhere).groupBy(scheduledTourBookings.status),
  ]);
  const statusCounts = Object.fromEntries(statusRows.map((r) => [r.status, r.n])) as Record<string, number>;
  return { rows, total, page: filters.page, pageCount: Math.max(1, Math.ceil(total / BOOKING_PAGE_SIZE)), statusCounts };
}

/** Tours that have at least one booking, for the list's tour filter. */
export async function listToursWithBookings(actor: Actor) {
  requirePermission(actor, "bookings:read");
  return db.select({ id: scheduledTours.id, title: scheduledTours.title, departureDate: scheduledTours.departureDate })
    .from(scheduledTours)
    .where(inArray(scheduledTours.id, db.select({ id: scheduledTourBookings.scheduledTourId }).from(scheduledTourBookings).where(bookingScope(actor))))
    .orderBy(desc(scheduledTours.departureDate), asc(scheduledTours.title));
}

export async function getBookingDetail(actor: Actor, id: string) {
  requirePermission(actor, "bookings:read");
  if (!isUuid(id)) return null;
  const [head] = await db.select({ booking: scheduledTourBookings, customer: customers, tour: scheduledTours })
    .from(scheduledTourBookings)
    .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId))
    .innerJoin(scheduledTours, eq(scheduledTours.id, scheduledTourBookings.scheduledTourId))
    .where(and(eq(scheduledTourBookings.id, id), bookingScope(actor))).limit(1);
  if (!head) return null;
  const [notes, activity, seatRow] = await Promise.all([
    db.select().from(internalNotes).where(and(eq(internalNotes.entityType, "scheduled_booking"), eq(internalNotes.entityId, id))).orderBy(desc(internalNotes.createdAt)),
    db.select().from(auditLogs).where(and(eq(auditLogs.entityType, "scheduled_booking"), eq(auditLogs.entityId, id))).orderBy(desc(auditLogs.createdAt)).limit(50),
    db.select({ n: sql<number>`coalesce(sum(${scheduledTourBookings.seats}), 0)`.mapWith(Number) }).from(scheduledTourBookings)
      .where(and(eq(scheduledTourBookings.scheduledTourId, head.tour.id), sql`${scheduledTourBookings.status} in ('confirmed','completed')`)),
  ]);
  const consumed = seatRow[0]?.n ?? 0;
  return { ...head, notes, activity, seatsTaken: consumed, seatsLeft: Math.max(0, head.tour.totalSeats - consumed) };
}

/** Spreadsheet-safe CSV of the filtered group bookings (newest first, capped). The export itself is audited. */
export async function exportBookingsCsv(actor: Actor, filters: BookingFilters) {
  requirePermission(actor, "bookings:read");
  const rows = await joined().where(whereFor(filters, actor)).orderBy(desc(scheduledTourBookings.createdAt)).limit(BOOKING_EXPORT_LIMIT);
  const header = ["Reference", "Status", "Received", "Tour", "Departure", "Return", "Customer", "Phone", "WhatsApp", "Email", "Seats", "Adults", "Children", "Currency", "Total"];
  const body = rows.map((r) => [r.reference, r.status, r.createdAt.toISOString(), r.tourTitle, r.departureDate, r.returnDate, r.customerName, r.phone, r.whatsappNumber, r.email, r.seats, r.adults, r.children, r.currencyCode, (r.totalMinor / 100).toFixed(2)]);
  await db.transaction((tx) => writeAudit(tx, actor, { action: "booking.export", entityType: "scheduled_booking", summary: `Exported ${rows.length} group bookings to CSV`, changes: { ...filters } }));
  return { csv: toCsv([header, ...body]), count: rows.length, truncated: rows.length === BOOKING_EXPORT_LIMIT };
}
