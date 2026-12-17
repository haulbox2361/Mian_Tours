/**
 * Trip ESTIMATE for the Custom Tour Planner (Part 06). Pure and deterministic.
 *
 * - All money is integer minor units in ONE currency (the catalog's). No floating-point money.
 * - Rates come only from the catalog, which the server loads from the database. The browser never sends a price.
 * - This is an estimate, not a quotation. Taxes, fees and discounts, the final quotation and its statuses belong to
 *   the pricing engine in Part 07 and are deliberately NOT here.
 * - Things that cannot be priced from the database (custom-quote vehicles, per-km vehicles) are listed as
 *   "to be quoted by our team" and are excluded from the total. Nothing is invented.
 */
import {
  computeTotals, perPerson, selectAdjustments, seasonDaysInTrip,
  type Adjustment, type AdjustmentLine, type CodeStatus, type PriceGroup,
} from "./pricing";
import {
  addDays, nightSchedule, nightsBetween, pickRate, travellersOf,
  type CatService, type PlannerCatalog, type TripPlan,
} from "./planner";

export const ESTIMATE_ENGINE_VERSION = "plan-estimate-2";

export type EstimateGroup = PriceGroup;

export type EstimateLine = {
  group: EstimateGroup;
  kind: "hotel_room" | "vehicle" | "service";
  /** Catalog ids, so the server can save the selection without trusting any text. */
  refs: { destinationId?: string; hotelId?: string; roomTypeId?: string; vehicleId?: string; serviceId?: string };
  label: string;
  /** Human description of how the number was reached, e.g. "2 rooms × 3 nights". */
  detail: string;
  /** line total = quantity × Σ(part.units × part.unitPriceMinor) */
  quantity: number;
  units: number;
  /** Price for one unit when it is the same for every unit, otherwise null (see parts). */
  unitPriceMinor: number | null;
  /** Units grouped by the rate that applied, so seasonal pricing is visible and auditable. */
  parts: { units: number; unitPriceMinor: number }[];
  totalMinor: number | null;
  needsQuote: boolean;
  note?: string;
};

export type Estimate = {
  engineVersion: string;
  /** Always "estimate". A final quotation is a different record, created by staff, with its own totals. */
  priceKind: "estimate";
  currency: string;
  travellers: number;
  nights: number;
  days: number;
  lines: EstimateLine[];
  /** Priced items per group, before fees, discounts and taxes. */
  subtotals: Record<EstimateGroup, number>;
  /** Sum of the four group subtotals. */
  baseSubtotalMinor: number;
  /** Fees and seasonal surcharges (added). */
  charges: AdjustmentLine[];
  /** Discounts, including a promo code if one was applied (taken off). */
  discounts: AdjustmentLine[];
  taxes: AdjustmentLine[];
  chargesMinor: number;
  discountMinor: number;
  taxMinor: number;
  /** "none" = no code entered, "applied" = valid, "invalid" = unknown, expired or not usable for this trip. */
  codeStatus: CodeStatus;
  grandTotalMinor: number;
  /** null when nothing in the plan could be priced. */
  perPersonMinor: number | null;
  /** True when something in the plan is priced by staff, so the real cost will be higher than the total shown. */
  hasQuoteItems: boolean;
  quoteNotes: string[];
  disclaimer: string;
};

export const ESTIMATE_DISCLAIMER =
  "This is an estimate based on the rates and charges currently on our website, not a confirmed price or quotation. Our team confirms availability and the final price, including anything not listed here, in your quotation.";

export type EstimateOptions = {
  /** The admin's active pricing rules (loaded on the server; never sent to the browser). */
  adjustments?: readonly Adjustment[];
  /** A discount code typed by the customer. */
  code?: string | null;
};

const MEAL_CATEGORIES = new Set(["breakfast", "lunch", "dinner"]);

function safeInt(n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Estimate overflow or invalid amount for ${what}`);
  return n;
}

/** Groups per-unit prices into {units, price} parts, preserving first-seen order. */
function groupPrices(prices: number[]): { units: number; unitPriceMinor: number }[] {
  const parts: { units: number; unitPriceMinor: number }[] = [];
  for (const p of prices) {
    const hit = parts.find((x) => x.unitPriceMinor === p);
    if (hit) hit.units += 1;
    else parts.push({ units: 1, unitPriceMinor: p });
  }
  return parts;
}

const sumParts = (parts: { units: number; unitPriceMinor: number }[]) => parts.reduce((n, p) => n + p.units * p.unitPriceMinor, 0);
const uniformPrice = (parts: { unitPriceMinor: number }[]) => (parts.length === 1 ? parts[0].unitPriceMinor : null);

function serviceUnitsDetail(svc: CatService, qty: number, travellers: number): { multiplier: number; detail: string } {
  switch (svc.pricingUnit) {
    case "per_person": return { multiplier: travellers, detail: `${travellers} traveller${travellers === 1 ? "" : "s"} × ${qty} time${qty === 1 ? "" : "s"}` };
    case "per_day": return { multiplier: 1, detail: `${qty} day${qty === 1 ? "" : "s"}` };
    case "per_trip": return { multiplier: 1, detail: qty === 1 ? "1 trip" : `${qty} trips` };
    default: return { multiplier: 1, detail: `${qty} × each` };
  }
}

/** The plan MUST already have passed validatePlan(). Lookups that fail here are programming errors and throw. */
export function estimatePlan(plan: TripPlan, catalog: PlannerCatalog, opts: EstimateOptions = {}): Estimate {
  const travellers = travellersOf(plan);
  const nights = nightsBetween(plan.departureDate, plan.returnDate);
  const days = nights + 1;
  const schedule = nightSchedule(plan);
  const lines: EstimateLine[] = [];
  const quoteNotes: string[] = [];

  // Accommodation: rooms × nights, priced night by night so seasonal rates apply to the right dates.
  for (const stay of plan.stays) {
    const stopIndex = plan.stops.findIndex((s) => s.destinationId === stay.destinationId);
    const hotel = catalog.hotels.find((h) => h.id === stay.hotelId);
    if (stopIndex < 0 || !hotel) throw new Error("estimatePlan: unknown stay");
    const stayNights = schedule.filter((n) => n.stopIndex === stopIndex);
    for (const sel of stay.rooms) {
      const room = hotel.rooms.find((r) => r.id === sel.roomTypeId);
      if (!room) throw new Error("estimatePlan: unknown room");
      const prices = stayNights.map((n) => {
        const rate = pickRate(room.rates, catalog.seasons, n.date);
        if (!rate) throw new Error("estimatePlan: room has no rate");
        return rate.priceMinor;
      });
      const parts = groupPrices(prices);
      const total = safeInt(sel.quantity * sumParts(parts), `${hotel.name} ${room.name}`);
      lines.push({
        group: "accommodation", kind: "hotel_room",
        refs: { destinationId: stay.destinationId, hotelId: hotel.id, roomTypeId: room.id },
        label: `${hotel.name} · ${room.name}`,
        detail: `${sel.quantity} room${sel.quantity === 1 ? "" : "s"} × ${stayNights.length} night${stayNights.length === 1 ? "" : "s"}`,
        quantity: sel.quantity, units: stayNights.length, unitPriceMinor: uniformPrice(parts), parts, totalMinor: total, needsQuote: false,
      });
    }
  }

  // Transport
  if (plan.vehicle) {
    const v = catalog.vehicles.find((x) => x.id === plan.vehicle!.vehicleId);
    if (!v) throw new Error("estimatePlan: unknown vehicle");
    const count = plan.vehicle.count;
    const model = plan.vehicle.pricingModel;
    const rates = v.rates.filter((r) => r.model === model && r.priceMinor !== null) as { seasonId: string | null; priceMinor: number }[];
    const base = { group: "transport" as const, kind: "vehicle" as const, refs: { vehicleId: v.id }, label: v.name, quantity: count };
    if (model === "per_day") {
      const prices = Array.from({ length: days }, (_, i) => {
        const rate = pickRate(rates, catalog.seasons, addDays(plan.departureDate, i));
        if (!rate) throw new Error("estimatePlan: vehicle has no per-day rate");
        return rate.priceMinor;
      });
      const parts = groupPrices(prices);
      lines.push({ ...base, detail: `${count} vehicle${count === 1 ? "" : "s"} × ${days} day${days === 1 ? "" : "s"}`, units: days, unitPriceMinor: uniformPrice(parts), parts, totalMinor: safeInt(count * sumParts(parts), v.name), needsQuote: false });
    } else if (model === "per_trip") {
      const rate = pickRate(rates, catalog.seasons, plan.departureDate);
      if (!rate) throw new Error("estimatePlan: vehicle has no per-trip rate");
      const parts = [{ units: 1, unitPriceMinor: rate.priceMinor }];
      lines.push({ ...base, detail: `${count} vehicle${count === 1 ? "" : "s"} for the whole trip`, units: 1, unitPriceMinor: rate.priceMinor, parts, totalMinor: safeInt(count * rate.priceMinor, v.name), needsQuote: false });
    } else {
      const why = model === "per_km"
        ? `${v.name} is charged per kilometre. The total depends on the route distance, so our team will quote it.`
        : `${v.name} is priced on request. Our team will send you a quotation.`;
      quoteNotes.push(why);
      lines.push({ ...base, detail: "To be quoted by our team", units: 1, unitPriceMinor: null, parts: [], totalMinor: null, needsQuote: true, note: why });
    }
  }

  // Services (rates use the season that applies on the departure date)
  for (const sel of plan.services) {
    const svc = catalog.services.find((s) => s.id === sel.serviceId);
    if (!svc) throw new Error("estimatePlan: unknown service");
    const rate = pickRate(svc.rates, catalog.seasons, plan.departureDate);
    if (!rate) throw new Error("estimatePlan: service has no rate");
    const { multiplier, detail } = serviceUnitsDetail(svc, sel.quantity, travellers);
    const parts = [{ units: sel.quantity, unitPriceMinor: rate.priceMinor }];
    lines.push({
      group: MEAL_CATEGORIES.has(svc.category) ? "meals" : "services", kind: "service",
      refs: { serviceId: svc.id, destinationId: svc.destinationId ?? undefined },
      label: svc.name, detail, quantity: multiplier, units: sel.quantity, unitPriceMinor: rate.priceMinor, parts,
      totalMinor: safeInt(multiplier * sel.quantity * rate.priceMinor, svc.name), needsQuote: false,
    });
  }

  const subtotals: Record<EstimateGroup, number> = { accommodation: 0, transport: 0, meals: 0, services: 0 };
  for (const l of lines) if (l.totalMinor !== null) subtotals[l.group] += l.totalMinor;
  const priced = lines.some((l) => l.totalMinor !== null);

  const { adjustments, codeStatus } = selectAdjustments(opts.adjustments ?? [], { currency: catalog.currency, departureDate: plan.departureDate, code: opts.code });
  const totals = computeTotals({
    groupSubtotals: subtotals, travellers, tripDays: days, adjustments,
    seasonDays: (id) => {
      const season = catalog.seasons.find((x) => x.id === id);
      return season ? seasonDaysInTrip(season, plan.departureDate, plan.returnDate) : 0;
    },
  });

  return {
    engineVersion: ESTIMATE_ENGINE_VERSION, priceKind: "estimate", currency: catalog.currency, travellers, nights, days, lines, subtotals,
    baseSubtotalMinor: totals.baseSubtotalMinor, charges: totals.charges, discounts: totals.discounts, taxes: totals.taxes,
    chargesMinor: totals.chargesMinor, discountMinor: totals.discountMinor, taxMinor: totals.taxMinor, codeStatus,
    grandTotalMinor: totals.grandTotalMinor, perPersonMinor: priced ? perPerson(totals.grandTotalMinor, travellers) : null,
    hasQuoteItems: lines.some((l) => l.needsQuote), quoteNotes, disclaimer: ESTIMATE_DISCLAIMER,
  };
}
