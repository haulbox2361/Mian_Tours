import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { auditLogs, customTourInquiries, customers, inquiryDestinations, inquiryPriceSnapshots, inquirySelections, internalNotes, quotations } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { toCsv } from "@/lib/admin-form";
import { INQUIRY_STATUSES, OPEN_INQUIRY_STATUSES } from "@/lib/inquiry-status";
import type { Estimate } from "@/lib/planner-estimate";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { assignedFilter, inquiryScope } from "./scope";
import { isUuid, isoDate } from "./_shared";

export const INQUIRY_PAGE_SIZE = 25;
export const INQUIRY_EXPORT_LIMIT = 5000;

const filterSchema = z.object({
  q: z.string().trim().max(100).catch("").default(""),
  status: z.enum([...INQUIRY_STATUSES, "open", "all"]).catch("all").default("all"),
  from: isoDate.nullish().catch(null).transform((v) => v ?? null),
  to: isoDate.nullish().catch(null).transform((v) => v ?? null),
  assigned: z.enum(["all", "me", "none"]).catch("all").default("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type InquiryFilters = z.output<typeof filterSchema>;

/** Reads filters from URL search params. Anything invalid falls back to "no filter" instead of failing the page. */
export function parseInquiryFilters(sp: Record<string, string | string[] | undefined>): InquiryFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  return filterSchema.parse({ q: one("q"), status: one("status"), assigned: one("assigned"), from: one("from"), to: one("to"), page: one("page") });
}

/** LIKE wildcards typed by staff are searched for literally. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function whereFor(f: InquiryFilters, actor: Actor): SQL | undefined {
  const c: (SQL | undefined)[] = [inquiryScope(actor), assignedFilter(customTourInquiries.assignedTo, f.assigned, actor)];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    const digits = f.q.replace(/\D/g, "");
    c.push(or(
      ilike(customTourInquiries.reference, like), ilike(customers.fullName, like), ilike(customers.email, like), ilike(customers.phone, like),
      digits.length >= 3 && /^[\d\s()+.-]+$/.test(f.q) ? ilike(customers.phoneNormalized, `%${digits.replace(/^0+/, "")}%`) : undefined,
    ));
  }
  if (f.status === "open") c.push(inArray(customTourInquiries.status, [...OPEN_INQUIRY_STATUSES]));
  else if (f.status !== "all") c.push(eq(customTourInquiries.status, f.status));
  if (f.from) c.push(gte(customTourInquiries.createdAt, sql`${f.from}::date`));
  if (f.to) c.push(lt(customTourInquiries.createdAt, sql`(${f.to}::date + 1)`));
  return and(...c);
}

// Written with the table name spelled out: drizzle prints a bare column name inside a sub-select otherwise.
const placesSql = sql<string | null>`(select string_agg(d.destination_name_snapshot, ' → ' order by d.position) from inquiry_destinations d where d.inquiry_id = "custom_tour_inquiries"."id")`;

const listColumns = {
  id: customTourInquiries.id, reference: customTourInquiries.reference, status: customTourInquiries.status,
  createdAt: customTourInquiries.createdAt, departureCity: customTourInquiries.departureCity,
  departureDate: customTourInquiries.departureDate, returnDate: customTourInquiries.returnDate,
  adults: customTourInquiries.adults, children: customTourInquiries.children,
  currencyCode: customTourInquiries.currencyCode, estimatedTotalMinor: customTourInquiries.estimatedTotalMinor,
  customerId: customers.id, customerName: customers.fullName, phone: customers.phone, whatsappNumber: customers.whatsappNumber, email: customers.email,
  places: placesSql,
};

export async function listInquiries(actor: Actor, filters: InquiryFilters) {
  requirePermission(actor, "bookings:read");
  const where = whereFor(filters, actor);
  const base = () => db.select(listColumns).from(customTourInquiries).innerJoin(customers, eq(customers.id, customTourInquiries.customerId));
  const [rows, [{ total }], statusRows] = await Promise.all([
    base().where(where).orderBy(desc(customTourInquiries.createdAt), desc(customTourInquiries.id)).limit(INQUIRY_PAGE_SIZE).offset((filters.page - 1) * INQUIRY_PAGE_SIZE),
    db.select({ total: count() }).from(customTourInquiries).innerJoin(customers, eq(customers.id, customTourInquiries.customerId)).where(where),
    db.select({ status: customTourInquiries.status, n: count() }).from(customTourInquiries).where(inquiryScope(actor)).groupBy(customTourInquiries.status),
  ]);
  const statusCounts = Object.fromEntries(statusRows.map((r) => [r.status, r.n])) as Record<string, number>;
  return { rows, total, page: filters.page, pageCount: Math.max(1, Math.ceil(total / INQUIRY_PAGE_SIZE)), statusCounts };
}

export async function getInquiryDetail(actor: Actor, id: string) {
  requirePermission(actor, "bookings:read");
  if (!isUuid(id)) return null;
  const [head] = await db.select({ inquiry: customTourInquiries, customer: customers }).from(customTourInquiries)
    .innerJoin(customers, eq(customers.id, customTourInquiries.customerId)).where(and(eq(customTourInquiries.id, id), inquiryScope(actor))).limit(1);
  if (!head) return null;
  const [places, selections, [snapshot], notes, quoteRows, activity, otherInquiries] = await Promise.all([
    db.select().from(inquiryDestinations).where(eq(inquiryDestinations.inquiryId, id)).orderBy(asc(inquiryDestinations.position)),
    db.select({ sel: inquirySelections, position: inquiryDestinations.position }).from(inquirySelections)
      .leftJoin(inquiryDestinations, eq(inquiryDestinations.id, inquirySelections.inquiryDestinationId))
      .where(eq(inquirySelections.inquiryId, id)).orderBy(asc(inquirySelections.kind), asc(inquiryDestinations.position), asc(inquirySelections.createdAt)),
    db.select().from(inquiryPriceSnapshots).where(eq(inquiryPriceSnapshots.inquiryId, id)).orderBy(desc(inquiryPriceSnapshots.createdAt)).limit(1),
    db.select().from(internalNotes).where(and(eq(internalNotes.entityType, "custom_inquiry"), eq(internalNotes.entityId, id))).orderBy(desc(internalNotes.createdAt)),
    db.select().from(quotations).where(eq(quotations.inquiryId, id)).orderBy(desc(quotations.version)),
    db.select().from(auditLogs).where(and(eq(auditLogs.entityType, "custom_inquiry"), eq(auditLogs.entityId, id))).orderBy(desc(auditLogs.createdAt)).limit(50),
    db.select({ id: customTourInquiries.id, reference: customTourInquiries.reference, status: customTourInquiries.status, createdAt: customTourInquiries.createdAt })
      .from(customTourInquiries).where(and(eq(customTourInquiries.customerId, head.customer.id), sql`${customTourInquiries.id} <> ${id}`, inquiryScope(actor))).orderBy(desc(customTourInquiries.createdAt)).limit(10),
  ]);
  return {
    ...head, places, selections: selections.map((s) => ({ ...s.sel, position: s.position })), notes, quotations: quoteRows, activity, otherInquiries,
    snapshot: snapshot ? { ...snapshot, estimate: (snapshot.breakdown as { estimate?: Estimate }).estimate ?? null, discountCode: (snapshot.breakdown as { discountCode?: string | null }).discountCode ?? null } : null,
  };
}

const noteBody = z.string().trim().min(1, "Write a note first").max(2000, "Notes can be up to 2000 characters");

export async function addInquiryNote(actor: Actor, inquiryId: string, body: unknown) {
  requirePermission(actor, "notes:write");
  const text = noteBody.safeParse(body);
  if (!text.success) throw new AppError(text.error.issues[0].message, "VALIDATION", { note: [text.error.issues[0].message] });
  if (!isUuid(inquiryId)) throw new AppError("Inquiry not found.", "NOT_FOUND");
  return db.transaction(async (tx) => {
    const [inq] = await tx.select({ reference: customTourInquiries.reference }).from(customTourInquiries).where(and(eq(customTourInquiries.id, inquiryId), inquiryScope(actor))).limit(1);
    if (!inq) throw new AppError("Inquiry not found.", "NOT_FOUND");
    const [note] = await tx.insert(internalNotes).values({ entityType: "custom_inquiry", entityId: inquiryId, body: text.data, authorId: actor.id }).returning();
    await writeAudit(tx, actor, { action: "inquiry.note", entityType: "custom_inquiry", entityId: inquiryId, summary: `${inq.reference}: internal note added` });
    return note;
  });
}

/** Spreadsheet-safe CSV of the filtered inquiries (newest first, capped). The export itself is audited. */
export async function exportInquiriesCsv(actor: Actor, filters: InquiryFilters) {
  requirePermission(actor, "bookings:read");
  const rows = await db.select(listColumns).from(customTourInquiries).innerJoin(customers, eq(customers.id, customTourInquiries.customerId))
    .where(whereFor(filters, actor)).orderBy(desc(customTourInquiries.createdAt)).limit(INQUIRY_EXPORT_LIMIT);
  const header = ["Reference", "Status", "Received", "Customer", "Phone", "WhatsApp", "Email", "Departure city", "Destinations", "Departure", "Return", "Adults", "Children", "Currency", "Estimated total"];
  const body = rows.map((r) => [r.reference, r.status, r.createdAt.toISOString(), r.customerName, r.phone, r.whatsappNumber, r.email, r.departureCity, r.places, r.departureDate, r.returnDate, r.adults, r.children, r.currencyCode,
    r.estimatedTotalMinor === null ? "" : (r.estimatedTotalMinor / 100).toFixed(2)]);
  await db.transaction((tx) => writeAudit(tx, actor, { action: "inquiry.export", entityType: "custom_inquiry", summary: `Exported ${rows.length} inquiries to CSV`, changes: { ...filters } }));
  return { csv: toCsv([header, ...body]), count: rows.length, truncated: rows.length === INQUIRY_EXPORT_LIMIT };
}
