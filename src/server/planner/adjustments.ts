import "server-only";
import { asc, eq, and } from "drizzle-orm";
import { db } from "@/db/client";
import { pricingAdjustments } from "@/db/schema";
import { PRICE_GROUPS, type Adjustment, type AdjustmentKind, type PriceGroup } from "@/lib/pricing";
import { showSampleData } from "@/server/public/settings";

/**
 * The admin's active pricing rules (fees, seasonal surcharges, discounts, taxes). SERVER ONLY: this list includes promo
 * codes, so it is never sent to the browser; the browser only ever receives the lines that applied to a trip.
 * Sample rules follow the same "show sample data" switch as every other sample record.
 */
export async function loadAdjustments(): Promise<Adjustment[]> {
  const show = await showSampleData();
  const rows = await db.select().from(pricingAdjustments)
    .where(and(eq(pricingAdjustments.isActive, true), show ? undefined : eq(pricingAdjustments.isSample, false)))
    .orderBy(asc(pricingAdjustments.sortOrder), asc(pricingAdjustments.name));
  return rows.map((r) => ({
    id: r.id, name: r.name, kind: r.kind as AdjustmentKind, calc: r.calc as "percent" | "fixed",
    percentBp: r.percentBp, amountMinor: r.amountMinor, currency: r.currencyCode, per: r.per as "trip" | "person",
    appliesTo: r.appliesTo.filter((g): g is PriceGroup => (PRICE_GROUPS as readonly string[]).includes(g)),
    seasonId: r.seasonId, code: r.code, validFrom: r.validFrom, validTo: r.validTo, sortOrder: r.sortOrder,
  }));
}
