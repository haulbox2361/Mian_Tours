import "server-only";
import { and, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { customTourInquiries, customers, quotations, scheduledTourBookings, scheduledTours } from "@/db/schema";
import { requirePermission, type Actor } from "./actor";
import { bookingScope, customerScope, inquiryScope } from "./scope";
import { escapeLikeText, isUuid } from "./_shared";

export const CUSTOMER_PAGE_SIZE = 25;

const mine = (scope: SQL | undefined) => (scope ? sql` and ${scope}` : sql``);

export async function listCustomers(actor: Actor, opts: { q?: string; page?: number } = {}) {
  requirePermission(actor, "customers:read");
  const q = opts.q?.trim().slice(0, 100);
  const page = Math.min(Math.max(Math.trunc(opts.page ?? 1) || 1, 1), 10_000);
  const search = q ? (() => {
    const like = `%${escapeLikeText(q)}%`;
    const digits = q.replace(/\D/g, "");
    return or(ilike(customers.fullName, like), ilike(customers.email, like), ilike(customers.phone, like), digits.length >= 3 && /^[\d\s()+.-]+$/.test(q) ? ilike(customers.phoneNormalized, `%${digits.replace(/^0+/, "")}%`) : undefined);
  })() : undefined;
  const where = and(customerScope(actor), search);
  const [{ total }] = await db.select({ total: count() }).from(customers).where(where);
  const rows = await db.select({
    id: customers.id, fullName: customers.fullName, phone: customers.phone, email: customers.email, createdAt: customers.createdAt,
    inquiries: sql<number>`(select count(*) from custom_tour_inquiries where custom_tour_inquiries.customer_id = "customers"."id"${mine(inquiryScope(actor))})::int`.mapWith(Number),
    bookings: sql<number>`(select count(*) from scheduled_tour_bookings where scheduled_tour_bookings.customer_id = "customers"."id"${mine(bookingScope(actor))})::int`.mapWith(Number),
  }).from(customers).where(where).orderBy(desc(customers.createdAt)).limit(CUSTOMER_PAGE_SIZE).offset((page - 1) * CUSTOMER_PAGE_SIZE);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / CUSTOMER_PAGE_SIZE)) };
}

/** One customer with every custom inquiry, quotation and group booking, newest first. Null when unknown. */
export async function getCustomerDetail(actor: Actor, id: string) {
  requirePermission(actor, "customers:read");
  if (!isUuid(id)) return null;
  const [customer] = await db.select().from(customers).where(and(eq(customers.id, id), customerScope(actor))).limit(1);
  if (!customer) return null;
  const [inquiries, quotes, bookings] = await Promise.all([
    db.select({ id: customTourInquiries.id, reference: customTourInquiries.reference, status: customTourInquiries.status, departureDate: customTourInquiries.departureDate, returnDate: customTourInquiries.returnDate,
      totalMinor: customTourInquiries.estimatedTotalMinor, currencyCode: customTourInquiries.currencyCode, createdAt: customTourInquiries.createdAt })
      .from(customTourInquiries).where(and(eq(customTourInquiries.customerId, id), inquiryScope(actor))).orderBy(desc(customTourInquiries.createdAt)),
    db.select({ id: quotations.id, reference: quotations.reference, status: quotations.status, totalMinor: quotations.totalMinor, currencyCode: quotations.currencyCode, createdAt: quotations.createdAt })
      .from(quotations).innerJoin(customTourInquiries, eq(customTourInquiries.id, quotations.inquiryId)).where(and(eq(customTourInquiries.customerId, id), inquiryScope(actor))).orderBy(desc(quotations.createdAt)),
    db.select({ id: scheduledTourBookings.id, reference: scheduledTourBookings.reference, status: scheduledTourBookings.status, seats: scheduledTourBookings.seats, totalMinor: scheduledTourBookings.totalMinor,
      currencyCode: scheduledTourBookings.currencyCode, createdAt: scheduledTourBookings.createdAt, tourId: scheduledTours.id, tourTitle: scheduledTours.title, departureDate: scheduledTours.departureDate })
      .from(scheduledTourBookings).innerJoin(scheduledTours, eq(scheduledTours.id, scheduledTourBookings.scheduledTourId))
      .where(and(eq(scheduledTourBookings.customerId, id), bookingScope(actor))).orderBy(desc(scheduledTourBookings.createdAt)),
  ]);
  return { customer, inquiries, quotations: quotes, bookings };
}
