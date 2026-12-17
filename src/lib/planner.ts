/**
 * Custom Tour Planner rules (Part 06). Pure functions: no database, no React, safe to run anywhere.
 *
 * The browser uses these only to guide the customer (disable "Next", show messages). The SERVER runs the same
 * validation again before it calculates a price or saves anything, so nothing here is trusted.
 *
 * Assumptions (also in docs/ARCHITECTURE.md):
 *  - Children occupy a bed/seat and count as travellers everywhere (same rule as scheduled tours in Part 05).
 *  - Every night of the trip is spent in exactly one destination; a destination with 0 nights is a pass-through stop.
 *  - Accommodation, transport and services are all optional. Anything not chosen is simply not in the estimate.
 *  - Only ONE currency is ever used: the company default. Rates in other currencies are never loaded.
 */
import { z } from "zod";
import { buildCustomTripMessage, type CustomTripMessageData, type CustomTripMessageKind } from "./whatsapp-messages";

// ---------------------------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------------------------
export const PLANNER_LIMITS = {
  maxStops: 8,
  maxTripDays: 60,
  maxAdults: 40,
  maxChildren: 40,
  maxTravellers: 60,
  maxRoomsPerType: 10,
  maxVehicles: 10,
} as const;

export const PRICING_MODELS = ["per_day", "per_trip", "per_km", "custom_quote"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];

// ---------------------------------------------------------------------------------------------------------------
// Catalog (what the customer can choose from). Built on the server from the database; plain JSON so it can be
// sent to the browser for display. Prices here are shown to the customer but are never trusted on the way back.
// ---------------------------------------------------------------------------------------------------------------
export type CatRate = { seasonId: string | null; priceMinor: number };
export type CatVehicleRate = { model: PricingModel; seasonId: string | null; priceMinor: number | null };
export type CatSeason = { id: string; name: string; startDate: string; endDate: string; priority: number };

export type CatDestination = { id: string; slug: string; name: string; summary: string | null; coverImageUrl: string | null; attractions: string[] };
export type CatRoom = {
  id: string; name: string; description: string | null; maxOccupancy: number; bedConfiguration: string | null; imageUrl: string | null;
  /** Always contains a base rate (seasonId null). Rooms without one are not offered. */
  rates: CatRate[];
};
export type CatHotel = {
  id: string; name: string; destinationId: string; category: string; starRating: number | null; description: string | null;
  amenities: string[]; coverImageUrl: string | null; images: string[]; rooms: CatRoom[];
};
export type CatVehicle = {
  id: string; name: string; vehicleType: string; description: string | null; passengerCapacity: number; luggageCapacity: number | null;
  imageUrl: string | null;
  /** One entry per rate. A vehicle without any usable rate carries a single custom_quote entry ("price on request"). */
  rates: CatVehicleRate[];
};
export type CatService = {
  id: string; name: string; category: string; description: string | null; pricingUnit: string; destinationId: string | null;
  /** Always contains a base rate (seasonId null). */
  rates: CatRate[];
};

export type PlannerCatalog = {
  currency: string;
  cities: { id: string; name: string }[];
  destinations: CatDestination[];
  hotels: CatHotel[];
  vehicles: CatVehicle[];
  services: CatService[];
  seasons: CatSeason[];
};

// ---------------------------------------------------------------------------------------------------------------
// The plan (what the customer has chosen). Same shape in the browser and on the server.
// ---------------------------------------------------------------------------------------------------------------
export function isRealIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

const isoDate = z.string().refine(isRealIsoDate, "Enter a valid date");
const id = z.string().uuid();

export const tripPlanSchema = z.object({
  departureCity: id,
  departureDate: isoDate,
  returnDate: isoDate,
  adults: z.coerce.number().int("Enter a whole number").min(1, "At least one adult is required").max(PLANNER_LIMITS.maxAdults),
  children: z.coerce.number().int("Enter a whole number").min(0).max(PLANNER_LIMITS.maxChildren).default(0),
  stops: z.array(z.object({ destinationId: id, nights: z.number().int().min(0).max(PLANNER_LIMITS.maxTripDays) })).min(1, "Choose at least one destination").max(PLANNER_LIMITS.maxStops),
  stays: z.array(z.object({
    destinationId: id,
    hotelId: id,
    rooms: z.array(z.object({ roomTypeId: id, quantity: z.number().int().min(1).max(PLANNER_LIMITS.maxRoomsPerType) })).min(1).max(10),
  })).max(PLANNER_LIMITS.maxStops).default([]),
  vehicle: z.object({ vehicleId: id, pricingModel: z.enum(PRICING_MODELS), count: z.number().int().min(1).max(PLANNER_LIMITS.maxVehicles) }).nullable().default(null),
  services: z.array(z.object({ serviceId: id, quantity: z.number().int().min(1).max(50) })).max(30).default([]),
});
export type TripPlan = z.infer<typeof tripPlanSchema>;

// ---------------------------------------------------------------------------------------------------------------
// Dates and nights
// ---------------------------------------------------------------------------------------------------------------
export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Number of nights between two ISO dates (can be negative if the order is wrong). */
export function nightsBetween(departure: string, ret: string): number {
  return Math.round((Date.parse(`${ret}T00:00:00Z`) - Date.parse(`${departure}T00:00:00Z`)) / 86_400_000);
}

/** Splits the trip's nights across the destinations as evenly as possible; the earliest stops get the remainder. */
export function suggestNights(totalNights: number, stopCount: number): number[] {
  if (stopCount <= 0) return [];
  const total = Math.max(0, totalNights);
  const base = Math.floor(total / stopCount);
  const extra = total % stopCount;
  return Array.from({ length: stopCount }, (_, i) => base + (i < extra ? 1 : 0));
}

export function travellersOf(plan: Pick<TripPlan, "adults" | "children">): number {
  return plan.adults + plan.children;
}

/** One entry per night of the trip, saying which stop (index into plan.stops) it is spent in. */
export function nightSchedule(plan: Pick<TripPlan, "departureDate" | "stops">): { date: string; stopIndex: number }[] {
  const out: { date: string; stopIndex: number }[] = [];
  plan.stops.forEach((s, stopIndex) => {
    for (let k = 0; k < s.nights; k++) out.push({ date: addDays(plan.departureDate, out.length), stopIndex });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Seasonal rates
// ---------------------------------------------------------------------------------------------------------------
/**
 * Picks the rate that applies on a date: the highest-priority season containing the date that has a rate for this item,
 * otherwise the base rate (seasonId null). Returns undefined when there is neither.
 */
export function pickRate<T extends { seasonId: string | null }>(rates: readonly T[], seasons: readonly CatSeason[], date: string): T | undefined {
  const active = seasons
    .filter((s) => s.startDate <= date && date <= s.endDate)
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  for (const s of active) {
    const hit = rates.find((r) => r.seasonId === s.id);
    if (hit) return hit;
  }
  return rates.find((r) => r.seasonId === null);
}

/**
 * A stable text form of the customer's CHOICES (not their contact details or discount code). Two submissions of the same
 * trip produce the same text however the lists were ordered, which is how duplicate inquiries are recognised.
 */
export function canonicalPlanKey(plan: TripPlan): string {
  const byId = <T extends { [k: string]: unknown }>(items: T[], key: keyof T) => [...items].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
  return JSON.stringify({
    c: plan.departureCity, d: [plan.departureDate, plan.returnDate], t: [plan.adults, plan.children],
    s: plan.stops.map((x) => [x.destinationId, x.nights]),
    h: byId(plan.stays, "destinationId").map((st) => [st.destinationId, st.hotelId, byId(st.rooms, "roomTypeId").map((r) => [r.roomTypeId, r.quantity])]),
    v: plan.vehicle ? [plan.vehicle.vehicleId, plan.vehicle.pricingModel, plan.vehicle.count] : null,
    x: byId(plan.services, "serviceId").map((x) => [x.serviceId, x.quantity]),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------------------------
export type PlanIssue = { path: string; message: string };

export const STEPS = [
  { id: 1, key: "destinations", label: "Destinations" },
  { id: 2, key: "travel", label: "Travel details" },
  { id: 3, key: "stay", label: "Accommodation" },
  { id: 4, key: "transport", label: "Transport" },
  { id: 5, key: "services", label: "Services" },
  { id: 6, key: "review", label: "Review" },
  { id: 7, key: "itinerary", label: "Itinerary" },
  { id: 8, key: "estimate", label: "Estimate" },
] as const;

/** Which screen should show an error for this path. */
export function stepForPath(path: string): number {
  if (path.startsWith("stops")) return 1;
  if (path.startsWith("trip") || ["departureCity", "departureDate", "returnDate", "adults", "children"].includes(path)) return 2;
  if (path.startsWith("stays")) return 3;
  if (path.startsWith("vehicle")) return 4;
  if (path.startsWith("services")) return 5;
  return 8;
}

export function validatePlan(plan: TripPlan, catalog: PlannerCatalog, today: string): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  const destById = new Map(catalog.destinations.map((d) => [d.id, d]));
  const nameOf = (destId: string) => destById.get(destId)?.name ?? "this destination";
  const travellers = travellersOf(plan);

  // 1. Destinations
  const stopIds = plan.stops.map((s) => s.destinationId);
  if (stopIds.length === 0) add("stops", "Choose at least one destination.");
  if (new Set(stopIds).size !== stopIds.length) add("stops", "Each destination can only be added once.");
  if (stopIds.some((d) => !destById.has(d))) add("stops", "One of the selected destinations is no longer available. Please choose again.");
  if (stopIds.length > PLANNER_LIMITS.maxStops) add("stops", `You can add up to ${PLANNER_LIMITS.maxStops} destinations.`);

  // 2. Travel details
  if (!catalog.cities.some((c) => c.id === plan.departureCity)) add("trip.departureCity", "Choose your departure city.");
  let datesOk = isRealIsoDate(plan.departureDate) && isRealIsoDate(plan.returnDate);
  if (!datesOk) add("trip.dates", "Choose valid departure and return dates.");
  else if (plan.departureDate < today) { add("trip.dates", "The departure date cannot be in the past."); datesOk = false; }
  else if (plan.returnDate < plan.departureDate) { add("trip.dates", "The return date cannot be before the departure date."); datesOk = false; }
  else if (nightsBetween(plan.departureDate, plan.returnDate) + 1 > PLANNER_LIMITS.maxTripDays) {
    add("trip.dates", `For trips longer than ${PLANNER_LIMITS.maxTripDays} days, please contact us directly.`); datesOk = false;
  }
  if (plan.adults < 1) add("trip.travellers", "At least one adult is required.");
  if (travellers > PLANNER_LIMITS.maxTravellers) add("trip.travellers", `For groups larger than ${PLANNER_LIMITS.maxTravellers}, please contact us directly.`);
  const totalNights = datesOk ? nightsBetween(plan.departureDate, plan.returnDate) : null;
  if (totalNights !== null) {
    const allocated = plan.stops.reduce((n, s) => n + s.nights, 0);
    if (allocated !== totalNights) add("trip.nights", `Your ${totalNights} night${totalNights === 1 ? "" : "s"} must be split across destinations (currently ${allocated} allocated).`);
  }

  // 3. Accommodation (optional per destination)
  const seenStay = new Set<string>();
  for (const stay of plan.stays) {
    const path = `stays.${stay.destinationId}`;
    const stop = plan.stops.find((s) => s.destinationId === stay.destinationId);
    if (seenStay.has(stay.destinationId)) { add(path, `Only one stay can be chosen for ${nameOf(stay.destinationId)}.`); continue; }
    seenStay.add(stay.destinationId);
    if (!stop) { add(path, "Accommodation was chosen for a destination that is not on your trip."); continue; }
    if (stop.nights === 0) { add(path, `No nights are planned in ${nameOf(stay.destinationId)}, so no accommodation is needed there.`); continue; }
    const hotel = catalog.hotels.find((h) => h.id === stay.hotelId);
    if (!hotel || hotel.destinationId !== stay.destinationId) { add(path, `That hotel is not available in ${nameOf(stay.destinationId)}. Please choose another.`); continue; }
    const roomIds = stay.rooms.map((r) => r.roomTypeId);
    if (new Set(roomIds).size !== roomIds.length) { add(path, "Each room type can only be listed once."); continue; }
    let capacity = 0;
    let roomCount = 0;
    let roomsOk = true;
    for (const sel of stay.rooms) {
      const room = hotel.rooms.find((r) => r.id === sel.roomTypeId);
      if (!room) { add(path, `A selected room is no longer available at ${hotel.name}. Please choose again.`); roomsOk = false; break; }
      capacity += room.maxOccupancy * sel.quantity;
      roomCount += sel.quantity;
    }
    if (!roomsOk) continue;
    if (capacity < travellers) add(path, `The rooms you chose sleep ${capacity}, but you are travelling with ${travellers}. Add another room.`);
    else if (roomCount > travellers) add(path, `You have chosen ${roomCount} rooms for ${travellers} traveller${travellers === 1 ? "" : "s"}. Please reduce the rooms.`);
  }

  // 4. Transport (optional)
  if (plan.vehicle) {
    const v = catalog.vehicles.find((x) => x.id === plan.vehicle!.vehicleId);
    if (!v) add("vehicle", "That vehicle is no longer available. Please choose another.");
    else {
      if (!v.rates.some((r) => r.model === plan.vehicle!.pricingModel)) add("vehicle", "That pricing option is not available for this vehicle.");
      if (v.passengerCapacity * plan.vehicle.count < travellers) {
        add("vehicle", `${plan.vehicle.count} × ${v.name} carries ${v.passengerCapacity * plan.vehicle.count}, but you are travelling with ${travellers}. Add another vehicle or choose a larger one.`);
      }
    }
  }

  // 5. Services (optional)
  const tripDays = totalNights === null ? PLANNER_LIMITS.maxTripDays : totalNights + 1;
  const seenService = new Set<string>();
  for (const sel of plan.services) {
    const path = `services.${sel.serviceId}`;
    const svc = catalog.services.find((s) => s.id === sel.serviceId);
    if (!svc) { add(path, "A selected service is no longer available."); continue; }
    if (seenService.has(sel.serviceId)) { add(path, `${svc.name} was added twice.`); continue; }
    seenService.add(sel.serviceId);
    if (svc.destinationId && !stopIds.includes(svc.destinationId)) { add(path, `${svc.name} is only offered in ${nameOf(svc.destinationId)}, which is not on your trip.`); continue; }
    const max = maxServiceQuantity(svc, tripDays);
    if (sel.quantity > max) add(path, `${svc.name}: choose ${max} or fewer.`);
  }

  return issues;
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers used by the planner screens (pure, so they are unit-tested)
// ---------------------------------------------------------------------------------------------------------------
export const baseRate = (rates: readonly { seasonId: string | null; priceMinor: number | null }[]): number | null =>
  rates.find((r) => r.seasonId === null)?.priceMinor ?? null;

/** Lowest base nightly rate across a hotel's rooms (display only). */
export function hotelFromPrice(hotel: CatHotel): number | null {
  const prices = hotel.rooms.map((r) => baseRate(r.rates)).filter((p): p is number => p !== null);
  return prices.length ? Math.min(...prices) : null;
}

/** Most a customer can pick for a service. Per-day and per-person services cannot exceed the number of trip days. */
export function maxServiceQuantity(svc: Pick<CatService, "pricingUnit">, tripDays: number): number {
  return svc.pricingUnit === "per_day" || svc.pricingUnit === "per_person" ? Math.max(1, tripDays) : svc.pricingUnit === "per_trip" ? 10 : 50;
}

export function defaultServiceQuantity(svc: Pick<CatService, "pricingUnit" | "category">, tripDays: number): number {
  const mealOrDaily = ["breakfast", "lunch", "dinner"].includes(svc.category) || svc.pricingUnit === "per_day";
  return Math.min(maxServiceQuantity(svc, tripDays), mealOrDaily ? Math.max(1, tripDays) : 1);
}

/** A sensible starting room choice: enough rooms of the hotel's first room type to sleep everyone. */
export function defaultRooms(hotel: CatHotel, travellers: number): { roomTypeId: string; quantity: number }[] {
  const room = hotel.rooms[0];
  if (!room) return [];
  return [{ roomTypeId: room.id, quantity: Math.min(PLANNER_LIMITS.maxRoomsPerType, Math.max(1, Math.ceil(travellers / room.maxOccupancy))) }];
}

const MODEL_PRIORITY: readonly PricingModel[] = ["per_day", "per_trip", "per_km", "custom_quote"];

/** Pricing options a customer can pick for a vehicle, in display order. */
export function vehicleModels(vehicle: CatVehicle): PricingModel[] {
  const have = new Set(vehicle.rates.map((r) => r.model));
  return MODEL_PRIORITY.filter((m) => have.has(m));
}

export function defaultVehicleCount(vehicle: CatVehicle, travellers: number): number {
  return Math.min(PLANNER_LIMITS.maxVehicles, Math.max(1, Math.ceil(travellers / vehicle.passengerCapacity)));
}

/**
 * Keeps a plan internally consistent after the customer changes something earlier in the flow:
 * re-splits nights when the trip length or the set of destinations changes, and drops stays/services that no longer apply.
 *
 * Pass the plan as it was BEFORE the change. A customer's own night split is respected: nights are only re-split
 * when the total number of nights or the set of destinations differs from `previous` (reordering keeps each
 * destination's nights). Without `previous`, nights are re-split whenever they do not add up.
 */
export function normalizePlan(plan: TripPlan, catalog: PlannerCatalog, previous?: TripPlan): TripPlan {
  const totalOf = (p: TripPlan): number | null =>
    isRealIsoDate(p.departureDate) && isRealIsoDate(p.returnDate) && p.returnDate >= p.departureDate ? nightsBetween(p.departureDate, p.returnDate) : null;
  const idSet = (p: TripPlan) => p.stops.map((s) => s.destinationId).sort().join(",");

  let stops = plan.stops;
  const totalNights = totalOf(plan);
  if (totalNights !== null) {
    const allocated = stops.reduce((n, s) => n + s.nights, 0);
    const resplit = previous ? totalOf(previous) !== totalNights || idSet(previous) !== idSet(plan) : allocated !== totalNights;
    if (resplit) {
      const split = suggestNights(totalNights, stops.length);
      stops = stops.map((s, i) => ({ ...s, nights: split[i] }));
    }
  }
  const nightsOf = new Map(stops.map((s) => [s.destinationId, s.nights]));
  const stays = plan.stays.filter((st) => (nightsOf.get(st.destinationId) ?? 0) > 0);
  const tripDays = totalNights === null ? PLANNER_LIMITS.maxTripDays : totalNights + 1;
  const services = plan.services.flatMap((sel) => {
    const svc = catalog.services.find((s) => s.id === sel.serviceId);
    if (!svc || (svc.destinationId && !nightsOf.has(svc.destinationId))) return [];
    return [{ ...sel, quantity: Math.min(sel.quantity, maxServiceQuantity(svc, tripDays)) }];
  });
  return { ...plan, stops, stays, services };
}

// ---------------------------------------------------------------------------------------------------------------
// Suggested itinerary. A SUGGESTION built from what the customer chose and what the admin entered for each
// destination. It never contains travel times, opening hours or availability, and it says so.
// ---------------------------------------------------------------------------------------------------------------
export const ITINERARY_DISCLAIMER =
  "This is a suggested plan, not a confirmed booking. Travel times, hotel and vehicle availability and every arrangement are confirmed only when our team confirms them with you.";

export type ItineraryDay = {
  day: number;
  date: string;
  title: string;
  /** Plain sentences. Never contain times. */
  items: string[];
  overnight: { destination: string; hotel: string | null; rooms: number } | null;
};

export type Itinerary = { days: ItineraryDay[]; disclaimer: string; summary: string[] };

export function buildItinerary(plan: TripPlan, catalog: PlannerCatalog): Itinerary {
  const city = catalog.cities.find((c) => c.id === plan.departureCity)?.name ?? "your departure city";
  const stops = plan.stops.map((s) => ({ ...s, dest: catalog.destinations.find((d) => d.id === s.destinationId) }));
  const nameAt = (i: number) => (i < 0 || i >= stops.length ? city : stops[i].dest?.name ?? "the destination");
  const schedule = nightSchedule(plan);
  const totalNights = schedule.length;
  const usedSights = new Map<number, number>(); // per stop: how many suggested sights have been used

  const nextSights = (stopIndex: number, count: number): string[] => {
    const all = stops[stopIndex]?.dest?.attractions ?? [];
    const from = usedSights.get(stopIndex) ?? 0;
    const picked = all.slice(from, from + count);
    usedSights.set(stopIndex, from + picked.length);
    return picked;
  };

  const days: ItineraryDay[] = [];
  let prevEnd = -1; // -1 = departure city
  for (let d = 0; d <= totalNights; d++) {
    const date = addDays(plan.departureDate, d);
    const isLast = d === totalNights;
    const end = isLast ? stops.length : schedule[d].stopIndex; // stops.length = back home
    const items: string[] = [];

    if (end !== prevEnd) {
      const via = stops.map((_, i) => i).filter((i) => i > prevEnd && i < end).map(nameAt);
      items.push(isLast ? `Travel back to ${city}${prevEnd >= 0 ? ` from ${nameAt(prevEnd)}` : ""}.` : `Travel from ${nameAt(prevEnd)} to ${nameAt(end)}.`);
      if (via.length) items.push(`Passing through: ${via.join(", ")} (no overnight stay planned).`);
    }

    const here = isLast ? prevEnd : end;
    if (here >= 0 && here < stops.length) {
      const arrivedToday = end !== prevEnd;
      const sights = nextSights(here, arrivedToday ? 2 : 3);
      if (sights.length) items.push(`${arrivedToday ? "If time allows" : "Suggested sights"} in ${nameAt(here)}: ${sights.join(", ")}.`);
      else if (!arrivedToday && !isLast) items.push(`A free day to explore ${nameAt(here)} at your own pace.`);
    }

    let overnight: ItineraryDay["overnight"] = null;
    if (!isLast) {
      const stay = plan.stays.find((s) => s.destinationId === stops[end].destinationId);
      const hotel = stay ? catalog.hotels.find((h) => h.id === stay.hotelId) : undefined;
      overnight = { destination: nameAt(end), hotel: hotel?.name ?? null, rooms: stay ? stay.rooms.reduce((n, r) => n + r.quantity, 0) : 0 };
    }

    const title = d === 0
      ? `Depart ${city}${end < stops.length ? ` for ${nameAt(end)}` : ""}`
      : isLast ? `Return to ${city}`
      : end !== prevEnd ? `${nameAt(prevEnd)} to ${nameAt(end)}` : `${nameAt(end)}`;
    days.push({ day: d + 1, date, title, items, overnight });
    prevEnd = isLast ? prevEnd : end;
  }

  const summary: string[] = [];
  if (plan.vehicle) {
    const v = catalog.vehicles.find((x) => x.id === plan.vehicle!.vehicleId);
    if (v) summary.push(`Transport requested: ${plan.vehicle.count} × ${v.name}.`);
  }
  for (const sel of plan.services) {
    const s = catalog.services.find((x) => x.id === sel.serviceId);
    if (s) summary.push(`Service requested: ${s.name}.`);
  }
  return { days, disclaimer: ITINERARY_DISCLAIMER, summary };
}

// ---------------------------------------------------------------------------------------------------------------
// WhatsApp message (click-to-chat). The wording lives in whatsapp-messages.ts; this only maps a plan to its data.
// ---------------------------------------------------------------------------------------------------------------
export function planToMessageData(
  plan: TripPlan,
  catalog: PlannerCatalog,
  opts: { reference?: string; customerName?: string; estimateText?: string | null; discountCode?: string | null; specialRequirements?: string | null },
): CustomTripMessageData {
  const city = catalog.cities.find((c) => c.id === plan.departureCity)?.name ?? "";
  const stays: CustomTripMessageData["stays"] = [];
  for (const stay of plan.stays) {
    const hotel = catalog.hotels.find((h) => h.id === stay.hotelId);
    if (!hotel) continue;
    stays.push({
      destination: catalog.destinations.find((d) => d.id === stay.destinationId)?.name ?? "",
      hotel: hotel.name,
      rooms: stay.rooms.map((r) => `${r.quantity} x ${hotel.rooms.find((x) => x.id === r.roomTypeId)?.name ?? "room"}`),
    });
  }
  const vehicle = plan.vehicle ? catalog.vehicles.find((v) => v.id === plan.vehicle!.vehicleId) : null;
  return {
    reference: opts.reference ?? null, customerName: opts.customerName ?? null,
    route: [city, ...plan.stops.map((s) => catalog.destinations.find((d) => d.id === s.destinationId)?.name ?? "")].filter(Boolean),
    departureDate: plan.departureDate, returnDate: plan.returnDate, adults: plan.adults, children: plan.children,
    stays,
    transport: vehicle && plan.vehicle ? `${plan.vehicle.count} x ${vehicle.name}` : null,
    services: plan.services.map((s) => catalog.services.find((x) => x.id === s.serviceId)?.name).filter((n): n is string => Boolean(n)),
    estimateText: opts.estimateText ?? null, discountCode: opts.discountCode ?? null, specialRequirements: opts.specialRequirements ?? null,
  };
}

export function buildPlanWhatsAppMessage(
  plan: TripPlan,
  catalog: PlannerCatalog,
  opts: { reference?: string; customerName?: string; estimateText?: string | null; discountCode?: string | null; specialRequirements?: string | null; kind?: CustomTripMessageKind; formatDate?: (iso: string) => string },
): string {
  return buildCustomTripMessage(planToMessageData(plan, catalog, opts), opts.kind ?? "inquiry");
}

export const HOTEL_CATEGORY_LABEL: Record<string, string> = {
  luxury: "Luxury", resort: "Resort", standard: "Hotel", guest_house: "Guest house", budget: "Budget",
};
export const VEHICLE_TYPE_ORDER = ["sedan", "suv", "prado", "land_cruiser", "jeep_4x4", "hiace", "grand_cabin", "coaster", "other"];
export const SERVICE_UNIT_LABEL: Record<string, string> = {
  per_person: "per person", per_day: "per day", per_trip: "per trip", per_unit: "each",
};
