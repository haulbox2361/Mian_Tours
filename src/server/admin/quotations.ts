import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, max, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { customTourInquiries, customers, inquiryDestinations, inquiryPriceSnapshots, inquirySelections, quotationLineItems, quotations } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { canTransitionInquiry, isOpenInquiry } from "@/lib/inquiry-status";
import type { Estimate } from "@/lib/planner-estimate";
import { PRICE_GROUPS } from "@/lib/pricing";
import { QUOTE_CATEGORIES, computeQuotation, isAdjustmentCategory, isGroupCategory, quotationSendProblems, type QuoteCategory, type QuoteLineInput } from "@/lib/quotation";
import { buildQuotationMessage, quotationWhatsappUrl } from "@/lib/quotation-message";
import { parseInput } from "@/lib/validation";
import { writeAudit } from "../audit";
import { getSiteSettings } from "../public/settings";
import { requirePermission, type Actor } from "./actor";
import { inquiryScope } from "./scope";
import { MAX_MINOR, escapeLikeText, isUuid, optionalDate, optionalText } from "./_shared";

export const QUOTATION_PAGE_SIZE = 25;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const notFound = () => new AppError("Quotation not found.", "NOT_FOUND");

const lineSchema = z.object({
  category: z.enum(QUOTE_CATEGORIES),
  description: z.string().trim().min(2, "Describe the item").max(200, "Keep it under 200 characters"),
  quantity: z.number().int("Whole numbers only").min(1, "At least 1").max(100_000),
  unitPriceMinor: z.number().int().min(0).max(MAX_MINOR),
  percentBp: z.number().int().min(1, "At least 0.01%").max(10_000, "At most 100%").nullish().transform((v) => v ?? null),
}).superRefine((l, ctx) => {
  if (l.percentBp !== null && !isAdjustmentCategory(l.category)) ctx.addIssue({ code: "custom", path: ["percentBp"], message: "Only charges, discounts and taxes can be a percentage" });
});
export const quotationInput = z.object({
  lines: z.array(lineSchema).max(80, "A quotation can have up to 80 lines"),
  notes: optionalText(2000),
  validUntil: optionalDate,
});
export type QuotationInput = z.input<typeof quotationInput>;

function calc(lines: QuoteLineInput[], currency: string) {
  try { return computeQuotation(lines, currency); } catch { throw new AppError("An amount is too large to add up safely.", "VALIDATION", { lines: ["Amount too large"] }); }
}

/* ------------------------------------------------------------------ reading */

export async function listQuotations(actor: Actor, opts: { q?: string; status?: string; page?: number } = {}) {
  requirePermission(actor, "quotations:read");
  const c: (SQL | undefined)[] = [inquiryScope(actor)];
  if (opts.q?.trim()) {
    const like = `%${escapeLikeText(opts.q.trim().slice(0, 100))}%`;
    c.push(or(ilike(quotations.reference, like), ilike(customers.fullName, like), ilike(customTourInquiries.reference, like)));
  }
  if (opts.status && ["draft", "sent", "accepted", "rejected", "expired"].includes(opts.status)) c.push(eq(quotations.status, opts.status));
  const where = and(...c);
  const page = Math.max(1, Math.min(10_000, opts.page ?? 1));
  const from = () => db.select({
    id: quotations.id, reference: quotations.reference, version: quotations.version, status: quotations.status, currencyCode: quotations.currencyCode,
    totalMinor: quotations.totalMinor, validUntil: quotations.validUntil, sentAt: quotations.sentAt, updatedAt: quotations.updatedAt,
    inquiryId: customTourInquiries.id, inquiryReference: customTourInquiries.reference, customerName: customers.fullName,
  }).from(quotations).innerJoin(customTourInquiries, eq(customTourInquiries.id, quotations.inquiryId)).innerJoin(customers, eq(customers.id, customTourInquiries.customerId));
  const [rows, [{ total }]] = await Promise.all([
    from().where(where).orderBy(desc(quotations.updatedAt)).limit(QUOTATION_PAGE_SIZE).offset((page - 1) * QUOTATION_PAGE_SIZE),
    db.select({ total: count() }).from(quotations).innerJoin(customTourInquiries, eq(customTourInquiries.id, quotations.inquiryId)).innerJoin(customers, eq(customers.id, customTourInquiries.customerId)).where(where),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / QUOTATION_PAGE_SIZE)) };
}

export async function getQuotation(actor: Actor, id: string) {
  requirePermission(actor, "quotations:read");
  if (!isUuid(id)) return null;
  const [head] = await db.select({ quotation: quotations, inquiry: customTourInquiries, customer: customers }).from(quotations)
    .innerJoin(customTourInquiries, eq(customTourInquiries.id, quotations.inquiryId)).innerJoin(customers, eq(customers.id, customTourInquiries.customerId))
    .where(and(eq(quotations.id, id), inquiryScope(actor))).limit(1);
  if (!head) return null;
  const [lines, places, versions] = await Promise.all([
    db.select().from(quotationLineItems).where(eq(quotationLineItems.quotationId, id)).orderBy(asc(quotationLineItems.sortOrder), asc(quotationLineItems.createdAt)),
    db.select().from(inquiryDestinations).where(eq(inquiryDestinations.inquiryId, head.inquiry.id)).orderBy(asc(inquiryDestinations.position)),
    db.select({ id: quotations.id, reference: quotations.reference, version: quotations.version, status: quotations.status, totalMinor: quotations.totalMinor }).from(quotations).where(eq(quotations.inquiryId, head.inquiry.id)).orderBy(desc(quotations.version)),
  ]);
  return { ...head, lines, places, versions };
}
export type QuotationDetail = NonNullable<Awaited<ReturnType<typeof getQuotation>>>;

/** WhatsApp message and link for the customer. Opening the link changes nothing. */
export async function getQuotationShare(actor: Actor, id: string) {
  requirePermission(actor, "quotations:read");
  const d = await getQuotation(actor, id);
  if (!d) throw notFound();
  const site = await getSiteSettings();
  const q = d.quotation, i = d.inquiry;
  const message = buildQuotationMessage({
    companyName: site.companyName, customerName: d.customer.fullName, reference: q.reference, inquiryReference: i.reference, currency: q.currencyCode,
    route: d.places.map((p) => p.destinationNameSnapshot).join(" → ") || null, departureDate: i.departureDate, returnDate: i.returnDate, travellers: i.adults + i.children,
    subtotalMinor: q.subtotalMinor, discountMinor: q.discountMinor, taxMinor: q.taxMinor, totalMinor: q.totalMinor, validUntil: q.validUntil,
  });
  return { message, url: quotationWhatsappUrl(d.customer.whatsappNumber ?? d.customer.phone, message) };
}

/* ------------------------------------------------------------------ creating */

const GROUP_OF_KIND: Record<string, QuoteCategory> = { hotel_room: "accommodation", vehicle: "transport", service: "services" };

type Selection = typeof inquirySelections.$inferSelect;

/** The customer's selected items as quotation lines. Totals are kept exactly; items staff must price start at zero. */
export function linesFromSelections(selections: Selection[]): QuoteLineInput[] {
  return selections.map((s) => {
    const d = s.details as { group?: string; detail?: string; needsQuote?: boolean };
    const category: QuoteCategory = d.group && isGroupCategory(d.group) ? d.group : GROUP_OF_KIND[s.kind] ?? "services";
    const base = d.detail ? `${s.nameSnapshot} (${d.detail})` : s.nameSnapshot;
    if (d.needsQuote || s.lineTotalMinor === null || s.unitPriceMinor === null) {
      return { category, description: `${base} (price to be confirmed)`.slice(0, 200), quantity: 1, unitPriceMinor: 0 };
    }
    const exact = s.quantity * s.units * s.unitPriceMinor === s.lineTotalMinor;
    return exact
      ? { category, description: base.slice(0, 200), quantity: s.quantity * s.units, unitPriceMinor: s.unitPriceMinor }
      : { category, description: base.slice(0, 200), quantity: 1, unitPriceMinor: s.lineTotalMinor };
  });
}

/** The estimate's fees, discounts and taxes as quotation lines. Plain percentages stay percentages so they follow edits. */
export function adjustmentLinesFromEstimate(est: Estimate | null): QuoteLineInput[] {
  if (!est) return [];
  const all = (g: unknown) => Array.isArray(g) && PRICE_GROUPS.every((x) => g.includes(x));
  const make = (category: "fee" | "discount" | "tax") => (l: Estimate["charges"][number]): QuoteLineInput =>
    l.basis.calc === "percent" && l.basis.seasonDays === null && l.basis.percentBp && (category === "tax" || all(l.basis.groups))
      ? { category, description: l.name.slice(0, 200), quantity: 1, unitPriceMinor: 0, percentBp: l.basis.percentBp }
      : { category, description: l.name.slice(0, 200), quantity: 1, unitPriceMinor: l.amountMinor };
  return [...est.charges.map(make("fee")), ...est.discounts.map(make("discount")), ...est.taxes.map(make("tax"))];
}

/**
 * Starts the next quotation version for an open inquiry. The first one is seeded from the customer's estimate; a revision
 * starts from the previous quotation. Only one draft can exist per inquiry. Staff then edit, price and send it.
 */
export async function createQuotation(actor: Actor, inquiryId: string) {
  requirePermission(actor, "quotations:write");
  if (!isUuid(inquiryId)) throw new AppError("Inquiry not found.", "NOT_FOUND");
  return db.transaction(async (tx) => {
    const [inq] = await tx.select().from(customTourInquiries).where(and(eq(customTourInquiries.id, inquiryId), inquiryScope(actor))).for("update");
    if (!inq) throw new AppError("Inquiry not found.", "NOT_FOUND");
    if (!isOpenInquiry(inq.status)) throw new AppError(`A quotation cannot be prepared for an inquiry that is "${inq.status.replace(/_/g, " ")}".`, "CONFLICT");
    const existing = await tx.select().from(quotations).where(eq(quotations.inquiryId, inquiryId)).orderBy(desc(quotations.version));
    if (existing.some((q) => q.status === "draft")) throw new AppError("There is already a draft quotation for this inquiry. Finish or delete it first.", "CONFLICT");

    let lines: QuoteLineInput[];
    if (existing.length) {
      const prev = await tx.select().from(quotationLineItems).where(eq(quotationLineItems.quotationId, existing[0].id)).orderBy(asc(quotationLineItems.sortOrder));
      lines = prev.map((l) => ({ category: l.category as QuoteCategory, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, percentBp: l.percentBp }));
    } else {
      const [selections, [snap]] = await Promise.all([
        tx.select().from(inquirySelections).where(eq(inquirySelections.inquiryId, inquiryId)).orderBy(asc(inquirySelections.kind), asc(inquirySelections.createdAt)),
        tx.select().from(inquiryPriceSnapshots).where(eq(inquiryPriceSnapshots.inquiryId, inquiryId)).orderBy(desc(inquiryPriceSnapshots.createdAt)).limit(1),
      ]);
      lines = [...linesFromSelections(selections), ...adjustmentLinesFromEstimate((snap?.breakdown as { estimate?: Estimate } | undefined)?.estimate ?? null)];
    }
    const [{ top }] = await tx.select({ top: max(quotations.version) }).from(quotations).where(eq(quotations.inquiryId, inquiryId));
    const version = (top ?? 0) + 1;
    const totals = calc(lines, inq.currencyCode);
    const [q] = await tx.insert(quotations).values({
      reference: `${inq.reference}-Q${version}`, inquiryId, version, status: "draft", currencyCode: inq.currencyCode,
      subtotalMinor: totals.subtotalMinor, discountMinor: totals.discountMinor, taxMinor: totals.taxMinor, totalMinor: totals.totalMinor, createdBy: actor.id,
    }).returning();
    if (totals.lines.length) {
      await tx.insert(quotationLineItems).values(totals.lines.map((l, sortOrder) => ({
        quotationId: q.id, category: l.category, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, totalMinor: l.totalMinor, percentBp: l.percentBp ?? null, sortOrder,
      })));
    }
    await writeAudit(tx, actor, { action: "quotation.create", entityType: "quotation", entityId: q.id, summary: `Created ${q.reference} for ${inq.reference}`, changes: { version, lines: lines.length, fromRevision: existing.length > 0 } });
    return q;
  });
}

/* ------------------------------------------------------------------ editing */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** "Not found" for a quotation whose inquiry this person is not allowed to see. */
async function assertQuotationAccess(tx: Tx, actor: Actor, id: string) {
  const [row] = await tx.select({ id: quotations.id }).from(quotations).innerJoin(customTourInquiries, eq(customTourInquiries.id, quotations.inquiryId))
    .where(and(eq(quotations.id, id), inquiryScope(actor)));
  if (!row) throw notFound();
}

async function lockDraft(tx: Tx, actor: Actor, id: string) {
  await assertQuotationAccess(tx, actor, id);
  const [q] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
  if (!q) throw notFound();
  if (q.status !== "draft") throw new AppError(`This quotation is ${q.status} and can no longer be edited. Create a revision instead.`, "CONFLICT");
  return q;
}

/** Replaces the draft's lines, notes and validity. Totals are ALWAYS recalculated here; amounts sent by the browser are ignored. */
export async function saveQuotation(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "quotations:write");
  if (!isUuid(id)) throw notFound();
  const input = parseInput(quotationInput, raw);
  return db.transaction(async (tx) => {
    const q = await lockDraft(tx, actor, id);
    const totals = calc(input.lines as QuoteLineInput[], q.currencyCode);
    await tx.delete(quotationLineItems).where(eq(quotationLineItems.quotationId, id));
    if (totals.lines.length) {
      await tx.insert(quotationLineItems).values(totals.lines.map((l, sortOrder) => ({
        quotationId: id, category: l.category, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, totalMinor: l.totalMinor, percentBp: l.percentBp ?? null, sortOrder,
      })));
    }
    const [row] = await tx.update(quotations).set({
      subtotalMinor: totals.subtotalMinor, discountMinor: totals.discountMinor, taxMinor: totals.taxMinor, totalMinor: totals.totalMinor, notes: input.notes, validUntil: input.validUntil,
    }).where(eq(quotations.id, id)).returning();
    await writeAudit(tx, actor, { action: "quotation.update", entityType: "quotation", entityId: id, summary: `Saved draft ${q.reference}`, changes: { lines: totals.lines.length, totalMinor: { from: q.totalMinor, to: totals.totalMinor } } });
    return { quotation: row, totals };
  });
}

export async function deleteDraftQuotation(actor: Actor, id: string) {
  requirePermission(actor, "quotations:write");
  if (!isUuid(id)) throw notFound();
  return db.transaction(async (tx) => {
    const q = await lockDraft(tx, actor, id);
    await tx.delete(quotations).where(eq(quotations.id, id));
    await writeAudit(tx, actor, { action: "quotation.delete", entityType: "quotation", entityId: id, summary: `Deleted draft ${q.reference}`, changes: { inquiryId: q.inquiryId, version: q.version } });
    return { inquiryId: q.inquiryId };
  });
}

/**
 * Marks a draft as sent (staff did send it) and moves the inquiry to "Quotation Sent". The draft is checked again first:
 * priced items, no unpriced lines, a validity date that has not passed. A sent quotation is frozen.
 */
export async function sendQuotation(actor: Actor, id: string) {
  requirePermission(actor, "quotations:write");
  requirePermission(actor, "bookings:update");
  if (!isUuid(id)) throw notFound();
  return db.transaction(async (tx) => {
    const q = await lockDraft(tx, actor, id);
    const lines = await tx.select().from(quotationLineItems).where(eq(quotationLineItems.quotationId, id)).orderBy(asc(quotationLineItems.sortOrder));
    const totals = calc(lines.map((l) => ({ category: l.category as QuoteCategory, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, percentBp: l.percentBp })), q.currencyCode);
    const problems = quotationSendProblems(totals, q.validUntil, todayUtc());
    if (problems.length) throw new AppError(problems.join(" "), "VALIDATION", { _form: problems });
    const [inq] = await tx.select().from(customTourInquiries).where(eq(customTourInquiries.id, q.inquiryId)).for("update");
    if (inq.status !== "quotation_sent" && !canTransitionInquiry(inq.status, "quotation_sent")) {
      throw new AppError(`The inquiry is "${inq.status.replace(/_/g, " ")}", so a quotation cannot be sent for it.`, "CONFLICT");
    }
    const [row] = await tx.update(quotations).set({ status: "sent", sentAt: new Date(), totalMinor: totals.totalMinor, subtotalMinor: totals.subtotalMinor, discountMinor: totals.discountMinor, taxMinor: totals.taxMinor }).where(eq(quotations.id, id)).returning();
    await writeAudit(tx, actor, { action: "quotation.send", entityType: "quotation", entityId: id, summary: `Marked ${q.reference} as sent`, changes: { totalMinor: totals.totalMinor, validUntil: q.validUntil } });
    if (inq.status !== "quotation_sent") {
      await tx.update(customTourInquiries).set({ status: "quotation_sent" }).where(eq(customTourInquiries.id, inq.id));
      await writeAudit(tx, actor, { action: "inquiry.quotation_sent", entityType: "custom_inquiry", entityId: inq.id, summary: `${inq.reference}: ${inq.status} -> quotation_sent (${q.reference})`, changes: { from: inq.status, to: "quotation_sent" } });
    }
    return row;
  });
}

const OUTCOMES = ["accepted", "rejected", "expired"] as const;
/** Records the customer's answer to a sent quotation. Accepting does not confirm the booking: staff confirm the inquiry separately. */
export async function setQuotationOutcome(actor: Actor, id: string, outcome: (typeof OUTCOMES)[number]) {
  requirePermission(actor, "quotations:write");
  if (!isUuid(id)) throw notFound();
  if (!(OUTCOMES as readonly string[]).includes(outcome)) throw new AppError("Unknown outcome.", "VALIDATION");
  return db.transaction(async (tx) => {
    await assertQuotationAccess(tx, actor, id);
    const [q] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
    if (!q) throw notFound();
    if (q.status !== "sent") throw new AppError(`Only a sent quotation can be marked ${outcome}. This one is ${q.status}.`, "CONFLICT");
    const [row] = await tx.update(quotations).set({ status: outcome }).where(eq(quotations.id, id)).returning();
    await writeAudit(tx, actor, { action: `quotation.${outcome}`, entityType: "quotation", entityId: id, summary: `${q.reference} marked ${outcome}` });
    return row;
  });
}

/** Used by the PDF route. Records the download in the audit log. */
export async function recordQuotationPdf(actor: Actor, id: string, reference: string) {
  await db.transaction((tx) => writeAudit(tx, actor, { action: "quotation.pdf", entityType: "quotation", entityId: id, summary: `Generated PDF for ${reference}` }));
}
export const quotationStatusesIn = (ids: string[]) => (ids.length ? db.select({ id: quotations.id, status: quotations.status }).from(quotations).where(inArray(quotations.id, ids)) : Promise.resolve([]));
