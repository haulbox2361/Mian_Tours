import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { customTourInquiries, customers, inquiryDestinations, inquiryPriceSnapshots, inquirySelections } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { OPEN_INQUIRY_STATUSES } from "@/lib/inquiry-status";
import {
  buildItinerary, canonicalPlanKey, planToMessageData, stepForPath, tripPlanSchema, validatePlan,
  type Itinerary, type PlannerCatalog, type TripPlan,
} from "@/lib/planner";
import { estimatePlan, type Estimate } from "@/lib/planner-estimate";
import { formatMoney } from "@/lib/format";
import { customTripRows } from "@/lib/request-summary";
import type { Adjustment } from "@/lib/pricing";
import { todayInPakistan } from "@/lib/tour-status";
import { normalizePhone, parseInput, phoneSchema } from "@/lib/validation";
import { generateReference } from "@/server/reservations";
import { queueNewRequestEmails } from "../notifications/outbox";
import { loadAdjustments } from "./adjustments";
import { loadPlannerCatalog } from "./catalog";

export type TripPreview = { itinerary: Itinerary; estimate: Estimate };

/** Parses the plan's shape, then checks it against the live catalog. Throws an AppError with per-field messages. */
export function checkPlan(rawPlan: unknown, catalog: PlannerCatalog, today = todayInPakistan()): TripPlan {
  const plan = parseInput(tripPlanSchema, rawPlan);
  const issues = validatePlan(plan, catalog, today);
  if (issues.length) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of issues) (fieldErrors[i.path] ??= []).push(i.message);
    const first = issues[0];
    throw new AppError(first.message, "VALIDATION", { ...fieldErrors, _step: [String(stepForPath(first.path))] });
  }
  return plan;
}

export type PreviewOptions = {
  /** A discount code typed by the customer. */
  code?: string | null;
  catalog?: PlannerCatalog;
  adjustments?: readonly Adjustment[];
};

/**
 * Steps 7 and 8: builds the suggested itinerary and the server-calculated estimate (rates, seasonal rates, fees,
 * discounts, taxes). Nothing is saved. An unusable discount code does not fail the preview: the estimate comes back
 * without the discount and `estimate.codeStatus` says "invalid", so the customer can correct it.
 */
export async function previewTrip(rawPlan: unknown, opts: PreviewOptions = {}): Promise<TripPreview> {
  const catalog = opts.catalog ?? (await loadPlannerCatalog());
  const plan = checkPlan(rawPlan, catalog);
  const adjustments = opts.adjustments ?? (await loadAdjustments());
  return { itinerary: buildItinerary(plan, catalog), estimate: estimatePlan(plan, catalog, { adjustments, code: opts.code }) };
}

// ---------------------------------------------------------------------------------------------------------------
// Submitting an inquiry (no account needed)
// ---------------------------------------------------------------------------------------------------------------
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const tripInquiryInput = z.object({
  plan: z.unknown(),
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  phone: phoneSchema,
  whatsappNumber: z.preprocess(emptyToNull, phoneSchema.nullish()),
  email: z.preprocess(emptyToNull, z.string().trim().email("Enter a valid email address").max(200).nullish()),
  specialRequirements: z.preprocess(emptyToNull, z.string().trim().max(1000).nullish()),
  /** Optional discount code. The server re-applies it; a code that does not work stops the submission. */
  discountCode: z.preprocess(emptyToNull, z.string().trim().max(32).nullish()),
  idempotencyKey: z.string().uuid(),
  /** Honeypot: real visitors never fill this in. */
  website: z.string().max(0, "Invalid submission").optional().default(""),
});

export type TripInquiryResult = { reference: string; estimatedTotalMinor: number | null; currencyCode: string; duplicate: boolean };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findByKey(key: string, ex: Pick<typeof db, "select"> = db): Promise<TripInquiryResult | null> {
  const [row] = await ex.select().from(customTourInquiries).where(eq(customTourInquiries.idempotencyKey, key)).limit(1);
  if (!row) return null;
  return { reference: row.reference, estimatedTotalMinor: row.estimatedTotalMinor, currencyCode: row.currencyCode, duplicate: true };
}

/**
 * Saves the customer's plan as a NEW INQUIRY. Everything is re-validated and re-priced from the database here;
 * the browser's numbers are never used. Safe to retry: the same idempotency key always returns the same reference.
 * Submitting does not confirm anything; staff review the inquiry and contact the customer.
 */
export async function submitTripInquiry(raw: unknown): Promise<TripInquiryResult> {
  const input = parseInput(tripInquiryInput, raw);
  const existing = await findByKey(input.idempotencyKey);
  if (existing) return existing;

  const catalog = await loadPlannerCatalog();
  const plan = checkPlan(input.plan, catalog);
  const estimate = estimatePlan(plan, catalog, { adjustments: await loadAdjustments(), code: input.discountCode });
  if (estimate.codeStatus === "invalid") {
    throw new AppError("That discount code is not valid for this trip.", "VALIDATION", { discountCode: ["That discount code is not valid for this trip."] });
  }
  const planFingerprint = createHash("sha256").update(canonicalPlanKey(plan)).digest("hex");
  const cityName = catalog.cities.find((c) => c.id === plan.departureCity)!.name;
  const estimatedTotalMinor = estimate.lines.some((l) => l.totalMinor !== null) ? estimate.grandTotalMinor : null;

  return db.transaction(async (tx) => {
    const again = await findByKey(input.idempotencyKey, tx);
    if (again) return again;

    const [customer] = await tx.insert(customers).values({
      fullName: input.fullName, phone: input.phone, phoneNormalized: normalizePhone(input.phone),
      whatsappNumber: input.whatsappNumber ?? null, email: input.email ?? null,
    }).onConflictDoUpdate({
      target: customers.phoneNormalized,
      set: { whatsappNumber: sql`coalesce(excluded.whatsapp_number, ${customers.whatsappNumber})`, email: sql`coalesce(excluded.email, ${customers.email})` },
    }).returning();

    // The upsert above waits on a parallel retry's uncommitted row, so look again now that it has committed.
    const retried = await findByKey(input.idempotencyKey, tx);
    if (retried) return retried;

    for (let attempt = 0; attempt < 6; attempt++) {
      const reference = generateReference("C");
      const [inquiry] = await tx.insert(customTourInquiries).values({
        reference, customerId: customer.id, status: "new_inquiry", departureCity: cityName,
        departureDate: plan.departureDate, returnDate: plan.returnDate, adults: plan.adults, children: plan.children,
        specialRequirements: input.specialRequirements ?? null, currencyCode: catalog.currency, estimatedTotalMinor,
        idempotencyKey: input.idempotencyKey, planFingerprint, source: "website",
      }).onConflictDoNothing().returning();
      if (!inquiry) {
        const dup = await findByKey(input.idempotencyKey, tx);
        if (dup) return dup;
        // The database allows one OPEN inquiry per customer per identical plan. Do not reveal the reference of the
        // existing one: anyone who only knows a phone number must not be able to read it.
        const [open] = await tx.select({ id: customTourInquiries.id }).from(customTourInquiries)
          .where(and(eq(customTourInquiries.customerId, customer.id), eq(customTourInquiries.planFingerprint, planFingerprint), inArray(customTourInquiries.status, [...OPEN_INQUIRY_STATUSES]))).limit(1);
        if (open) throw new AppError("We already have an open inquiry for this trip from this phone number. Our team will contact you soon. To change it, please call or message us.", "CONFLICT");
        continue; // reference collision: try another
      }
      const appliedCode = estimate.codeStatus === "applied" ? input.discountCode ?? null : null;
      await saveInquiryDetails(tx, inquiry.id, plan, catalog, estimate, appliedCode);
      // E-mails (when the admin has switched them on) are queued in this same transaction. They never block or fail the inquiry.
      await queueNewRequestEmails(tx, {
        kind: "custom_inquiry", id: inquiry.id, reference,
        customer: { fullName: customer.fullName, phone: input.phone, whatsappNumber: input.whatsappNumber ?? null, email: input.email ?? null },
        rows: customTripRows(planToMessageData(plan, catalog, {
          estimateText: estimatedTotalMinor === null ? null : `${formatMoney(estimatedTotalMinor, catalog.currency)}${estimate.hasQuoteItems ? " (plus items to be quoted)" : ""}`,
          discountCode: appliedCode, specialRequirements: input.specialRequirements ?? null,
        })),
      });
      return { reference, estimatedTotalMinor, currencyCode: catalog.currency, duplicate: false };
    }
    throw new AppError("Could not save your inquiry. Please try again.", "CONFLICT");
  });
}

async function saveInquiryDetails(tx: Tx, inquiryId: string, plan: TripPlan, catalog: PlannerCatalog, estimate: Estimate, discountCode: string | null) {
  const destRows = await tx.insert(inquiryDestinations).values(plan.stops.map((s, position) => ({
    inquiryId, destinationId: s.destinationId, position, nights: s.nights,
    destinationNameSnapshot: catalog.destinations.find((d) => d.id === s.destinationId)!.name,
  }))).returning();
  const rowForDest = new Map(destRows.map((r) => [r.destinationId, r.id]));

  if (estimate.lines.length) {
    await tx.insert(inquirySelections).values(estimate.lines.map((l) => ({
      inquiryId,
      inquiryDestinationId: l.kind === "hotel_room" && l.refs.destinationId ? rowForDest.get(l.refs.destinationId) ?? null : null,
      kind: l.kind,
      hotelId: l.refs.hotelId ?? null, roomTypeId: l.refs.roomTypeId ?? null, vehicleId: l.refs.vehicleId ?? null, serviceId: l.refs.serviceId ?? null,
      nameSnapshot: l.label, quantity: l.quantity, units: l.units,
      unitPriceMinor: l.unitPriceMinor, lineTotalMinor: l.totalMinor, currencyCode: estimate.currency,
      details: {
        group: l.group, detail: l.detail, parts: l.parts, needsQuote: l.needsQuote, note: l.note ?? null,
        ...(l.kind === "vehicle" && plan.vehicle ? { pricingModel: plan.vehicle.pricingModel } : {}),
      },
    })));
  }

  // Immutable record of exactly what the server calculated and showed, kept even if rates change later.
  await tx.insert(inquiryPriceSnapshots).values({
    inquiryId, engineVersion: estimate.engineVersion, currencyCode: estimate.currency,
    breakdown: { estimate, plan, discountCode }, grandTotalMinor: estimate.grandTotalMinor, perPersonMinor: estimate.perPersonMinor,
  });
}
