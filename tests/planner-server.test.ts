import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/lib/errors";
import type { PlannerCatalog, TripPlan } from "@/lib/planner";
import { loadPlannerCatalog } from "@/server/planner/catalog";
import { previewTrip, submitTripInquiry } from "@/server/planner/trip";

afterAll(async () => { await pg.end(); });

const tag = `pl${Date.now()}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const phone = (n: number) => `0300${String(Date.now()).slice(-6)}${n}`;
const uuid = () => crypto.randomUUID();

const ids: Record<string, string> = {};
const created = { hotels: [] as string[], vehicles: [] as string[], services: [] as string[], destinations: [] as string[], seasons: [] as string[] };

async function setSampleFlag(on: boolean) {
  await db.update(s.featureFlags).set({ enabled: on }).where(eq(s.featureFlags.key, "show_sample_data"));
}

async function mkHotel(name: string, over: Partial<typeof s.hotels.$inferInsert> = {}) {
  const [h] = await db.insert(s.hotels).values({ slug: `${tag}-${name}`, name: `${tag} ${name}`, destinationId: ids.dest, category: "standard", ...over }).returning();
  created.hotels.push(h.id);
  return h;
}
async function mkRoom(hotelId: string, name: string, maxOccupancy: number, rates: { seasonId?: string | null; priceMinor: number; currencyCode?: string }[], over: Partial<typeof s.roomTypes.$inferInsert> = {}) {
  const [r] = await db.insert(s.roomTypes).values({ hotelId, name, maxOccupancy, ...over }).returning();
  if (rates.length) await db.insert(s.roomRates).values(rates.map((x) => ({ roomTypeId: r.id, seasonId: x.seasonId ?? null, priceMinor: x.priceMinor, currencyCode: x.currencyCode ?? "PKR" })));
  return r;
}

beforeAll(async () => {
  await setSampleFlag(true);
  const [murree] = await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree"));
  const [lahore] = await db.select().from(s.cities).where(eq(s.cities.slug, "lahore"));
  ids.city = lahore.id;
  const [d] = await db.insert(s.destinations).values({ slug: `${tag}-dest`, name: `${tag} Valley`, countryId: murree.countryId, isPublished: true, attractions: ["Sight A", "Sight B"] }).returning();
  ids.dest = d.id; created.destinations.push(d.id);

  // A season that starts the day after departure, so the first night is base-rate and later nights are seasonal.
  const [season] = await db.insert(s.seasons).values({ name: `${tag} peak`, startDate: day(41), endDate: day(80), priority: 99 }).returning();
  ids.season = season.id; created.seasons.push(season.id);

  const hotel = await mkHotel("grand");
  ids.hotel = hotel.id;
  const dbl = await mkRoom(hotel.id, "Double", 2, [{ priceMinor: 1_000_000 }, { seasonId: season.id, priceMinor: 1_500_000 }]);
  // The unique index on room_rates ignores currency, so a foreign-currency room is a separate room type.
  await mkRoom(hotel.id, "Dollar", 2, [{ priceMinor: 9_999, currencyCode: "USD" }]);
  const fam = await mkRoom(hotel.id, "Family", 4, [{ priceMinor: 1_800_000 }]);
  ids.dbl = dbl.id; ids.fam = fam.id;

  const [veh] = await db.insert(s.vehicles).values({ slug: `${tag}-suv`, name: `${tag} SUV`, vehicleType: "suv", passengerCapacity: 6, luggageCapacity: 4 }).returning();
  await db.insert(s.vehicleRates).values([
    { vehicleId: veh.id, pricingModel: "per_day", priceMinor: 2_000_000 }, { vehicleId: veh.id, pricingModel: "per_day", seasonId: season.id, priceMinor: 3_000_000 },
    { vehicleId: veh.id, pricingModel: "per_trip", priceMinor: 8_000_000 }, { vehicleId: veh.id, pricingModel: "per_day", priceMinor: 1, currencyCode: "USD" },
  ]);
  const [vq] = await db.insert(s.vehicles).values({ slug: `${tag}-quote`, name: `${tag} Quote`, vehicleType: "land_cruiser", passengerCapacity: 6 }).returning();
  await db.insert(s.vehicleRates).values({ vehicleId: vq.id, pricingModel: "custom_quote", priceMinor: null });
  ids.suv = veh.id; ids.quote = vq.id;
  created.vehicles.push(veh.id, vq.id);

  const [svc] = await db.insert(s.services).values({ slug: `${tag}-bf`, name: `${tag} Breakfast`, category: "breakfast", pricingUnit: "per_person" }).returning();
  await db.insert(s.serviceRates).values({ serviceId: svc.id, priceMinor: 80_000 });
  ids.svc = svc.id; created.services.push(svc.id);
});

afterAll(async () => {
  const cust = await db.select({ id: s.customers.id }).from(s.customers).where(like(s.customers.fullName, `${tag}%`));
  if (cust.length) {
    await db.delete(s.customTourInquiries).where(inArray(s.customTourInquiries.customerId, cust.map((c) => c.id)));
    await db.delete(s.customers).where(inArray(s.customers.id, cust.map((c) => c.id)));
  }
  if (created.hotels.length) await db.delete(s.hotels).where(inArray(s.hotels.id, created.hotels));
  if (created.vehicles.length) await db.delete(s.vehicles).where(inArray(s.vehicles.id, created.vehicles));
  if (created.services.length) await db.delete(s.services).where(inArray(s.services.id, created.services));
  if (created.destinations.length) await db.delete(s.destinations).where(inArray(s.destinations.id, created.destinations));
  if (created.seasons.length) await db.delete(s.seasons).where(inArray(s.seasons.id, created.seasons));
  await setSampleFlag(true);
});

const plan = (over: Partial<TripPlan> = {}): TripPlan => ({
  departureCity: ids.city, departureDate: day(40), returnDate: day(43), adults: 2, children: 0,
  stops: [{ destinationId: ids.dest, nights: 3 }],
  stays: [{ destinationId: ids.dest, hotelId: ids.hotel, rooms: [{ roomTypeId: ids.dbl, quantity: 1 }] }],
  vehicle: null, services: [], ...over,
});
const ourHotel = (c: PlannerCatalog, id = ids.hotel) => c.hotels.find((h) => h.id === id);

describe("loadPlannerCatalog: what the planner may offer", () => {
  it("offers published destinations, departure cities, hotels with rooms, vehicles and services", async () => {
    const c = await loadPlannerCatalog();
    expect(c.currency).toBe("PKR");
    expect(c.cities.map((x) => x.name)).toContain("Lahore");
    expect(c.cities.map((x) => x.name)).not.toContain("Murree"); // not a departure city
    expect(c.destinations.find((d) => d.id === ids.dest)?.attractions).toEqual(["Sight A", "Sight B"]);
    expect(ourHotel(c)?.rooms.map((r) => r.name).sort()).toEqual(["Double", "Family"]);
    expect(c.vehicles.map((v) => v.id)).toContain(ids.suv);
    expect(c.services.map((x) => x.id)).toContain(ids.svc);
    expect(c.seasons.map((x) => x.id)).toContain(ids.season);
  });

  it("never mixes currencies: only PKR rates are loaded", async () => {
    const c = await loadPlannerCatalog();
    const dbl = ourHotel(c)!.rooms.find((r) => r.name === "Double")!;
    expect(dbl.rates.map((r) => r.priceMinor).sort((a, b) => a - b)).toEqual([1_000_000, 1_500_000]);
    expect(ourHotel(c)!.rooms.some((r) => r.name === "Dollar")).toBe(false); // a room priced only in USD cannot be offered in a PKR trip
    const suv = c.vehicles.find((v) => v.id === ids.suv)!;
    expect(suv.rates.some((r) => r.priceMinor === 1)).toBe(false);
  });

  it("a room that only has a foreign-currency rate is not offered, and a hotel without offerable rooms is hidden", async () => {
    const h = await mkHotel("usd-only");
    await mkRoom(h.id, "Room", 2, [{ priceMinor: 5_000, currencyCode: "USD" }]);
    expect(ourHotel(await loadPlannerCatalog(), h.id)).toBeUndefined();
  });

  it("a room with only a seasonal rate (no base rate) is not offered, because some dates could not be priced", async () => {
    const h = await mkHotel("seasonal-only");
    await mkRoom(h.id, "Room", 2, [{ seasonId: ids.season, priceMinor: 5_000 }]);
    expect(ourHotel(await loadPlannerCatalog(), h.id)).toBeUndefined();
  });

  it("hides inactive and soft-deleted hotels, unavailable rooms, and hotels of unpublished destinations", async () => {
    const inactive = await mkHotel("inactive", { isActive: false });
    await mkRoom(inactive.id, "R", 2, [{ priceMinor: 1000 }]);
    const deleted = await mkHotel("deleted", { deletedAt: new Date() });
    await mkRoom(deleted.id, "R", 2, [{ priceMinor: 1000 }]);
    const noRoom = await mkHotel("room-off");
    await mkRoom(noRoom.id, "Off", 2, [{ priceMinor: 1000 }], { isAvailable: false });
    const [hiddenDest] = await db.insert(s.destinations).values({ slug: `${tag}-hidden`, name: `${tag} Hidden`, countryId: (await db.select().from(s.destinations).where(eq(s.destinations.id, ids.dest)))[0].countryId, isPublished: false }).returning();
    created.destinations.push(hiddenDest.id);
    const inHidden = await mkHotel("in-hidden", { destinationId: hiddenDest.id });
    await mkRoom(inHidden.id, "R", 2, [{ priceMinor: 1000 }]);
    const c = await loadPlannerCatalog();
    for (const h of [inactive, deleted, noRoom, inHidden]) expect(ourHotel(c, h.id), h.slug).toBeUndefined();
    expect(c.destinations.map((d) => d.id)).not.toContain(hiddenDest.id);
  });

  it("hides unavailable and inactive vehicles and inactive services", async () => {
    const [off] = await db.insert(s.vehicles).values({ slug: `${tag}-off`, name: `${tag} Off`, vehicleType: "suv", passengerCapacity: 4, isAvailable: false }).returning();
    const [inact] = await db.insert(s.vehicles).values({ slug: `${tag}-inact`, name: `${tag} Inactive`, vehicleType: "suv", passengerCapacity: 4, isActive: false }).returning();
    const [svc] = await db.insert(s.services).values({ slug: `${tag}-inactive-svc`, name: `${tag} Gone`, category: "guide", pricingUnit: "per_day", isActive: false }).returning();
    await db.insert(s.serviceRates).values({ serviceId: svc.id, priceMinor: 1 });
    created.vehicles.push(off.id, inact.id); created.services.push(svc.id);
    const c = await loadPlannerCatalog();
    expect(c.vehicles.map((v) => v.id)).not.toContain(off.id);
    expect(c.vehicles.map((v) => v.id)).not.toContain(inact.id);
    expect(c.services.map((x) => x.id)).not.toContain(svc.id);
  });

  it("vehicles: custom-quote and rate-less vehicles are offered as 'price on request'; route-specific and base-less rates never set a price", async () => {
    const [v] = await db.insert(s.vehicles).values({ slug: `${tag}-route`, name: `${tag} Route`, vehicleType: "hiace", passengerCapacity: 12 }).returning();
    await db.insert(s.vehicleRates).values([
      { vehicleId: v.id, pricingModel: "per_trip", priceMinor: 1000, routeLabel: "Lahore to Hunza" },
      { vehicleId: v.id, pricingModel: "per_day", seasonId: ids.season, priceMinor: 2000 }, // seasonal only, no base
    ]);
    const [bare] = await db.insert(s.vehicles).values({ slug: `${tag}-bare`, name: `${tag} Bare`, vehicleType: "coaster", passengerCapacity: 20 }).returning();
    created.vehicles.push(v.id, bare.id);
    const c = await loadPlannerCatalog();
    expect(c.vehicles.find((x) => x.id === v.id)!.rates).toEqual([{ model: "custom_quote", seasonId: null, priceMinor: null }]);
    expect(c.vehicles.find((x) => x.id === bare.id)!.rates).toEqual([{ model: "custom_quote", seasonId: null, priceMinor: null }]);
    expect(c.vehicles.find((x) => x.id === ids.quote)!.rates).toEqual([{ model: "custom_quote", seasonId: null, priceMinor: null }]);
  });

  it("destination-specific services are only offered when their destination is offered", async () => {
    const [hiddenDest] = await db.insert(s.destinations).values({ slug: `${tag}-hid2`, name: `${tag} Hid2`, countryId: (await db.select().from(s.destinations).where(eq(s.destinations.id, ids.dest)))[0].countryId, isPublished: false }).returning();
    created.destinations.push(hiddenDest.id);
    const [svc] = await db.insert(s.services).values({ slug: `${tag}-scoped`, name: `${tag} Scoped`, category: "adventure", pricingUnit: "per_person", destinationId: hiddenDest.id }).returning();
    await db.insert(s.serviceRates).values({ serviceId: svc.id, priceMinor: 100 });
    created.services.push(svc.id);
    expect((await loadPlannerCatalog()).services.map((x) => x.id)).not.toContain(svc.id);
  });

  it("sample records vanish from the planner when the 'show sample data' flag is switched off", async () => {
    await setSampleFlag(false);
    try {
      const c = await loadPlannerCatalog();
      expect(c.destinations.some((d) => d.slug.startsWith("naran"))).toBe(false);
      expect(c.hotels.some((h) => h.name.startsWith("[SAMPLE]"))).toBe(false);
      expect(c.vehicles.some((v) => v.name.startsWith("[SAMPLE]"))).toBe(false);
      expect(c.destinations.map((d) => d.id)).toContain(ids.dest); // real (non-sample) data stays
    } finally { await setSampleFlag(true); }
  });
});

describe("previewTrip: server-side validation and estimate", () => {
  it("prices from the database, night by night with seasonal rates (1 base night + 2 seasonal nights)", async () => {
    const { estimate, itinerary } = await previewTrip(plan());
    expect(estimate.lines[0].totalMinor).toBe(1_000_000 + 2 * 1_500_000);
    expect(estimate.lines[0].parts).toEqual([{ units: 1, unitPriceMinor: 1_000_000 }, { units: 2, unitPriceMinor: 1_500_000 }]);
    expect(estimate.grandTotalMinor).toBe(4_000_000);
    expect(estimate.perPersonMinor).toBe(2_000_000);
    expect(itinerary.days).toHaveLength(4);
    expect(itinerary.days[0].overnight?.hotel).toContain("grand");
  });

  it("prices vehicles and services from the database too", async () => {
    const { estimate } = await previewTrip(plan({
      stays: [], vehicle: { vehicleId: ids.suv, pricingModel: "per_day", count: 1 }, services: [{ serviceId: ids.svc, quantity: 4 }],
    }));
    // 4 trip days: day 0 (base) + 3 seasonal days
    expect(estimate.subtotals.transport).toBe(2_000_000 + 3 * 3_000_000);
    expect(estimate.subtotals.meals).toBe(2 * 4 * 80_000);
  });

  it("a custom-quote vehicle is flagged for a quote and excluded from the total", async () => {
    const { estimate } = await previewTrip(plan({ vehicle: { vehicleId: ids.quote, pricingModel: "custom_quote", count: 1 } }));
    expect(estimate.hasQuoteItems).toBe(true);
    expect(estimate.grandTotalMinor).toBe(4_000_000);
  });

  it("rejects bad plans with a friendly message, field errors and the screen to return to", async () => {
    const cases: [string, Partial<TripPlan>, string][] = [
      ["past departure", { departureDate: day(-3), returnDate: day(0), stops: [{ destinationId: ids.dest, nights: 3 }] }, "2"],
      ["rooms too small", { adults: 5 }, "3"],
      ["unknown hotel", { stays: [{ destinationId: ids.dest, hotelId: uuid(), rooms: [{ roomTypeId: ids.dbl, quantity: 1 }] }] }, "3"],
      ["vehicle too small", { adults: 8, stays: [], vehicle: { vehicleId: ids.suv, pricingModel: "per_day", count: 1 } }, "4"],
      ["unknown destination", { stops: [{ destinationId: uuid(), nights: 3 }], stays: [] }, "1"],
      ["nights do not add up", { stops: [{ destinationId: ids.dest, nights: 1 }] }, "2"],
    ];
    for (const [name, over, step] of cases) {
      const err = await previewTrip(plan(over)).catch((e) => e);
      expect(err, name).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("VALIDATION");
      expect((err as AppError).fieldErrors?._step, name).toEqual([step]);
    }
  });

  it("rejects malformed input shapes (not just wrong values)", async () => {
    for (const bad of [null, "x", {}, { ...plan(), adults: "lots" }, { ...plan(), departureCity: "not-a-uuid" }, { ...plan(), stops: [] }]) {
      await expect(previewTrip(bad)).rejects.toBeInstanceOf(AppError);
    }
  });

  it("ignores any price the browser sends", async () => {
    const honest = await previewTrip(plan());
    const lying = await previewTrip({ ...plan(), grandTotalMinor: 1, estimatedTotalMinor: 1, stays: [{ ...plan().stays[0], priceMinor: 1, unitPriceMinor: 1, totalMinor: 1 }] });
    expect(lying.estimate).toEqual(honest.estimate);
  });
});

describe("submitTripInquiry: saving an inquiry", () => {
  const contact = (n: number, over: Record<string, unknown> = {}) => ({ fullName: `${tag} Customer ${n}`, phone: phone(n), ...over });
  const payload = (n: number, over: Record<string, unknown> = {}, p: unknown = plan()) => ({ plan: p, ...contact(n), idempotencyKey: uuid(), ...over });

  it("stores the inquiry, destinations, selections and an immutable price snapshot", async () => {
    const res = await submitTripInquiry(payload(1, { email: "a@b.test", specialRequirements: "Vegetarian" }, plan({
      vehicle: { vehicleId: ids.suv, pricingModel: "per_trip", count: 1 }, services: [{ serviceId: ids.svc, quantity: 2 }],
    })));
    expect(res.reference).toMatch(/^MTT-C-\d{4}-[A-HJKMNP-Z2-9]{6}$/);
    expect(res.duplicate).toBe(false);
    expect(res.currencyCode).toBe("PKR");

    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
    expect(inq).toMatchObject({ status: "new_inquiry", departureCity: "Lahore", adults: 2, children: 0, specialRequirements: "Vegetarian", source: "website", currencyCode: "PKR" });
    const expected = 4_000_000 + 8_000_000 + 2 * 2 * 80_000;
    expect(inq.estimatedTotalMinor).toBe(expected);
    expect(res.estimatedTotalMinor).toBe(expected);

    const dests = await db.select().from(s.inquiryDestinations).where(eq(s.inquiryDestinations.inquiryId, inq.id));
    expect(dests).toHaveLength(1);
    expect(dests[0]).toMatchObject({ position: 0, nights: 3, destinationNameSnapshot: `${tag} Valley` });

    const sel = await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, inq.id));
    expect(sel.map((x) => x.kind).sort()).toEqual(["hotel_room", "service", "vehicle"]);
    const room = sel.find((x) => x.kind === "hotel_room")!;
    expect(room).toMatchObject({ hotelId: ids.hotel, roomTypeId: ids.dbl, quantity: 1, units: 3, lineTotalMinor: 4_000_000, inquiryDestinationId: dests[0].id });
    expect(room.unitPriceMinor).toBeNull(); // mixed seasonal rates: no single unit price
    expect(sel.find((x) => x.kind === "vehicle")).toMatchObject({ vehicleId: ids.suv, lineTotalMinor: 8_000_000, details: expect.objectContaining({ pricingModel: "per_trip" }) });
    expect(sel.find((x) => x.kind === "service")).toMatchObject({ serviceId: ids.svc, quantity: 2, units: 2, lineTotalMinor: 320_000 });

    const [customer] = await db.select().from(s.customers).where(eq(s.customers.id, inq.customerId));
    expect(customer).toMatchObject({ fullName: `${tag} Customer 1`, email: "a@b.test" });

    const [snap] = await db.select().from(s.inquiryPriceSnapshots).where(eq(s.inquiryPriceSnapshots.inquiryId, inq.id));
    expect(snap).toMatchObject({ engineVersion: "plan-estimate-2", grandTotalMinor: expected, currencyCode: "PKR" });
    expect(snap.perPersonMinor).toBe(expected / 2);
  });

  it("the snapshot keeps the price the customer saw even if rates change afterwards", async () => {
    const res = await submitTripInquiry(payload(2));
    await db.update(s.roomRates).set({ priceMinor: 9_000_000 }).where(eq(s.roomRates.roomTypeId, ids.dbl));
    try {
      const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
      const [snap] = await db.select().from(s.inquiryPriceSnapshots).where(eq(s.inquiryPriceSnapshots.inquiryId, inq.id));
      expect(snap.grandTotalMinor).toBe(4_000_000);
      expect(inq.estimatedTotalMinor).toBe(4_000_000);
      expect((await previewTrip(plan())).estimate.grandTotalMinor).not.toBe(4_000_000); // new inquiries use the new rates
    } finally {
      await db.update(s.roomRates).set({ priceMinor: 1_000_000 }).where(eq(s.roomRates.roomTypeId, ids.dbl));
      await db.update(s.roomRates).set({ priceMinor: 1_500_000 }).where(eq(s.roomRates.seasonId, ids.season)); // the Double's seasonal row
    }
  });

  it("is idempotent: the same key returns the same reference and creates one row", async () => {
    const p = payload(3);
    const a = await submitTripInquiry(p);
    const b = await submitTripInquiry(p);
    expect(b.reference).toBe(a.reference);
    expect(b.duplicate).toBe(true);
    const rows = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.idempotencyKey, p.idempotencyKey));
    expect(rows).toHaveLength(1);
  });

  it("is safe under parallel double-submits: 8 simultaneous identical requests make exactly one inquiry", async () => {
    const p = payload(4);
    const results = await Promise.all(Array.from({ length: 8 }, () => submitTripInquiry(p)));
    expect(new Set(results.map((r) => r.reference)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    const rows = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.idempotencyKey, p.idempotencyKey));
    expect(rows).toHaveLength(1);
    const sel = await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, rows[0].id));
    expect(sel).toHaveLength(1);
  });

  it("different submissions get different references", async () => {
    const refs = await Promise.all([10, 11, 12, 13].map((n) => submitTripInquiry(payload(n)).then((r) => r.reference)));
    expect(new Set(refs).size).toBe(4);
  });

  it("de-duplicates customers by phone number whatever the format", async () => {
    const base = phone(20);
    const intl = `${base.slice(0, 4)} - ${base.slice(4)}`; // same digits, different punctuation
    const a = await submitTripInquiry(payload(20, { phone: base }));
    const b = await submitTripInquiry(payload(20, { phone: intl, email: "later@b.test" }, plan({ stays: [] }))); // a different trip: the same trip twice is blocked (see below)
    const rows = await db.select().from(s.customTourInquiries).where(inArray(s.customTourInquiries.reference, [a.reference, b.reference]));
    expect(new Set(rows.map((r) => r.customerId)).size).toBe(1);
    const [c] = await db.select().from(s.customers).where(eq(s.customers.id, rows[0].customerId));
    expect(c.email).toBe("later@b.test"); // newly supplied details are kept, the original name is not overwritten
  });

  it("saves nothing when the plan is invalid, and nothing when the contact details are invalid", async () => {
    const before = (await db.select().from(s.customTourInquiries)).length;
    const bad = await submitTripInquiry(payload(30, {}, plan({ adults: 9 }))).catch((e) => e); // rooms too small
    expect(bad).toBeInstanceOf(AppError);
    expect((bad as AppError).fieldErrors?._step).toEqual(["3"]);
    for (const over of [{ fullName: "A" }, { phone: "12" }, { email: "nope" }, { idempotencyKey: "x" }, { website: "http://spam" }, { specialRequirements: "x".repeat(1001) }]) {
      const e = await submitTripInquiry(payload(31, over)).catch((x) => x);
      expect(e, JSON.stringify(over)).toBeInstanceOf(AppError);
    }
    expect((await db.select().from(s.customTourInquiries)).length).toBe(before);
  });

  it("ignores prices sent by the browser; the stored total is the server's", async () => {
    const res = await submitTripInquiry(payload(40, { estimatedTotalMinor: 1, grandTotalMinor: 1, totalMinor: 1 }, { ...plan(), totalMinor: 1, stays: [{ ...plan().stays[0], priceMinor: 1 }] }));
    expect(res.estimatedTotalMinor).toBe(4_000_000);
  });

  it("an inquiry with only a to-be-quoted item stores no estimated total (not zero)", async () => {
    const res = await submitTripInquiry(payload(41, {}, plan({ stays: [], vehicle: { vehicleId: ids.quote, pricingModel: "custom_quote", count: 1 } })));
    expect(res.estimatedTotalMinor).toBeNull();
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
    expect(inq.estimatedTotalMinor).toBeNull();
    const [sel] = await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, inq.id));
    expect(sel).toMatchObject({ lineTotalMinor: null, unitPriceMinor: null, details: expect.objectContaining({ needsQuote: true }) });
  });

  it("an inquiry with nothing priced still saves (the team will quote it)", async () => {
    const res = await submitTripInquiry(payload(42, {}, plan({ stays: [] })));
    expect(res.estimatedTotalMinor).toBeNull();
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
    expect(await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, inq.id))).toHaveLength(0);
  });

  it("multi-destination trips keep destination order and link each hotel line to its destination", async () => {
    const [d2] = await db.insert(s.destinations).values({ slug: `${tag}-dest2`, name: `${tag} Lake`, countryId: (await db.select().from(s.destinations).where(eq(s.destinations.id, ids.dest)))[0].countryId, isPublished: true }).returning();
    created.destinations.push(d2.id);
    const h2 = await mkHotel("lake", { destinationId: d2.id });
    const room2 = await mkRoom(h2.id, "Twin", 2, [{ priceMinor: 700_000 }]);
    const p = plan({
      stops: [{ destinationId: d2.id, nights: 1 }, { destinationId: ids.dest, nights: 2 }],
      stays: [{ destinationId: ids.dest, hotelId: ids.hotel, rooms: [{ roomTypeId: ids.dbl, quantity: 1 }] }, { destinationId: d2.id, hotelId: h2.id, rooms: [{ roomTypeId: room2.id, quantity: 1 }] }],
    });
    const res = await submitTripInquiry(payload(50, {}, p));
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
    const dests = await db.select().from(s.inquiryDestinations).where(eq(s.inquiryDestinations.inquiryId, inq.id)).orderBy(s.inquiryDestinations.position);
    expect(dests.map((d) => [d.position, d.destinationNameSnapshot, d.nights])).toEqual([[0, `${tag} Lake`, 1], [1, `${tag} Valley`, 2]]);
    const sel = await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, inq.id));
    expect(sel.find((x) => x.roomTypeId === room2.id)!.inquiryDestinationId).toBe(dests[0].id);
    expect(sel.find((x) => x.roomTypeId === ids.dbl)!.inquiryDestinationId).toBe(dests[1].id);
    // Night 1 (day 40, Lake, base 700_000); nights 2 and 3 (days 41, 42, Valley, both in season 1_500_000).
    expect(res.estimatedTotalMinor).toBe(700_000 + 2 * 1_500_000);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Part 07: pricing rules, discount codes, duplicate protection, inquiry statuses
// ---------------------------------------------------------------------------------------------------------------
import { sql as dsql } from "drizzle-orm";
import { changeInquiryStatus } from "@/server/admin/inquiries";
import type { Actor } from "@/server/admin/actor";
import { loadAdjustments } from "@/server/planner/adjustments";

const ruleIds: string[] = [];
let deactivatedSamples: string[] = [];
const code = (name: string) => `${name}-${tag}`.slice(0, 32);

beforeAll(async () => {
  // Sample rules would apply to trips in their season, so they are switched off for these tests and restored afterwards.
  const active = await db.select({ id: s.pricingAdjustments.id }).from(s.pricingAdjustments).where(eq(s.pricingAdjustments.isSample, true));
  deactivatedSamples = active.map((r) => r.id);
  if (deactivatedSamples.length) await db.update(s.pricingAdjustments).set({ isActive: false }).where(inArray(s.pricingAdjustments.id, deactivatedSamples));
});
afterAll(async () => {
  if (ruleIds.length) await db.delete(s.pricingAdjustments).where(inArray(s.pricingAdjustments.id, ruleIds));
  if (deactivatedSamples.length) await db.update(s.pricingAdjustments).set({ isActive: true }).where(inArray(s.pricingAdjustments.id, deactivatedSamples));
  const inq = await db.select({ id: s.customTourInquiries.id }).from(s.customTourInquiries).innerJoin(s.customers, eq(s.customers.id, s.customTourInquiries.customerId)).where(like(s.customers.fullName, `${tag}%`));
  if (inq.length) {
    await db.delete(s.auditLogs).where(inArray(s.auditLogs.entityId, inq.map((i) => i.id)));
    await db.delete(s.internalNotes).where(inArray(s.internalNotes.entityId, inq.map((i) => i.id)));
  }
});

type RuleInsert = typeof s.pricingAdjustments.$inferInsert;
async function mkRule(over: Partial<RuleInsert> = {}) {
  const [r] = await db.insert(s.pricingAdjustments).values({ name: `${tag} rule`, kind: "fee", calc: "percent", percentBp: 1000, ...over } as RuleInsert).returning();
  ruleIds.push(r.id);
  return r;
}
async function dropRules(...ids: string[]) {
  await db.delete(s.pricingAdjustments).where(inArray(s.pricingAdjustments.id, ids));
}

describe("pricing rules in the database", () => {
  async function expectRejected(over: Partial<RuleInsert>, pgCode: string) {
    const err = await db.insert(s.pricingAdjustments).values({ name: `${tag} bad`, kind: "fee", calc: "percent", percentBp: 1000, ...over } as RuleInsert).then(() => null, (e) => e);
    expect(err, JSON.stringify(over)).not.toBeNull();
    expect((err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code).toBe(pgCode);
  }

  it("the database refuses nonsense rules", async () => {
    await expectRejected({ percentBp: 0 }, "23514");
    await expectRejected({ percentBp: 10_001 }, "23514");
    await expectRejected({ percentBp: null }, "23514"); // percent rule without a percentage
    await expectRejected({ percentBp: 1000, amountMinor: 5 }, "23514");
    await expectRejected({ calc: "fixed", percentBp: null, amountMinor: 1000 }, "23514"); // fixed without a currency
    await expectRejected({ calc: "fixed", percentBp: null, amountMinor: 0, currencyCode: "PKR" }, "23514");
    await expectRejected({ kind: "bribe" }, "23514");
    await expectRejected({ calc: "magic" }, "23514");
    await expectRejected({ per: "month" }, "23514");
    await expectRejected({ kind: "tax", code: "TAXCODE1" }, "23514"); // only discounts may carry a code
    await expectRejected({ kind: "discount", code: "no spaces" }, "23514");
    await expectRejected({ kind: "discount", code: "ab" }, "23514");
    await expectRejected({ appliesTo: [] }, "23514");
    await expectRejected({ appliesTo: ["flights"] }, "23514");
    await expectRejected({ validFrom: "2027-02-01", validTo: "2027-01-01" }, "23514");
  });
  it("promo codes are unique whatever the letter case", async () => {
    const c = code("UNIQ");
    await mkRule({ kind: "discount", code: c, isActive: false });
    await expectRejected({ kind: "discount", code: c.toLowerCase() }, "23505");
  });
  it("row level security and the updated_at trigger cover the new table", async () => {
    const r = await mkRule({ isActive: false });
    await new Promise((x) => setTimeout(x, 15));
    await db.update(s.pricingAdjustments).set({ sortOrder: 7 }).where(eq(s.pricingAdjustments.id, r.id));
    const [after] = await db.select().from(s.pricingAdjustments).where(eq(s.pricingAdjustments.id, r.id));
    expect(after.updatedAt.getTime()).toBeGreaterThan(r.updatedAt.getTime());
    const rls = await db.execute(dsql`select rowsecurity from pg_tables where tablename = 'pricing_adjustments'`);
    expect(rls[0].rowsecurity).toBe(true);
  });
  it("the development seed provides clearly labelled sample rules", async () => {
    const rows = await db.select().from(s.pricingAdjustments).where(eq(s.pricingAdjustments.isSample, true));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.name.startsWith("[SAMPLE]"))).toBe(true);
  });

  it("loadAdjustments returns only active rules, with codes server-side only", async () => {
    const on = await mkRule({ name: `${tag} on`, kind: "tax" });
    const off = await mkRule({ name: `${tag} off`, kind: "tax", isActive: false });
    const promo = await mkRule({ name: `${tag} promo`, kind: "discount", code: code("PROMO") });
    const all = await loadAdjustments();
    expect(all.map((a) => a.id)).toContain(on.id);
    expect(all.map((a) => a.id)).not.toContain(off.id);
    expect(all.find((a) => a.id === promo.id)).toMatchObject({ code: code("PROMO"), kind: "discount", percentBp: 1000, appliesTo: ["accommodation", "transport", "meals", "services"] });
    // The planner catalog is what the browser receives: it must never contain a promo code.
    expect(JSON.stringify(await loadPlannerCatalog())).not.toContain(code("PROMO"));
    await dropRules(on.id, off.id, promo.id);
  });
  it("sample rules obey the 'show sample data' switch like every other sample record", async () => {
    const r = await mkRule({ name: `${tag} sample`, isSample: true });
    try {
      expect((await loadAdjustments()).map((a) => a.id)).toContain(r.id);
      await setSampleFlag(false);
      expect((await loadAdjustments()).map((a) => a.id)).not.toContain(r.id);
    } finally { await setSampleFlag(true); await dropRules(r.id); }
  });

  describe("applied to a real trip (4 trip days, 3 of them in the season; hotel 3 nights = 4,000,000)", () => {
    it("fees, seasonal surcharge, discount and tax follow the documented order", async () => {
      const fee = await mkRule({ name: "Booking fee", kind: "fee", calc: "fixed", percentBp: null, amountMinor: 20_000, currencyCode: "PKR", per: "person" });
      const peak = await mkRule({ name: "Peak", kind: "surcharge", percentBp: 1000, appliesTo: ["accommodation"], seasonId: ids.season });
      const disc = await mkRule({ name: "Early bird", kind: "discount", percentBp: 500 });
      const tax = await mkRule({ name: "GST", kind: "tax", percentBp: 1600 });
      try {
        const { estimate: e } = await previewTrip(plan());
        // fee 2 x 20,000 = 40,000; peak 10% x 4,000,000 x 3/4 = 300,000; gross 4,340,000; discount 5% x 4,000,000 = 200,000; net 4,140,000; tax 16% = 662,400
        expect(e.charges.map((l) => [l.name, l.amountMinor])).toEqual([["Booking fee", 40_000], ["Peak", 300_000]]);
        expect(e.discounts.map((l) => l.amountMinor)).toEqual([200_000]);
        expect(e.taxes.map((l) => l.amountMinor)).toEqual([662_400]);
        expect(e.grandTotalMinor).toBe(4_802_400);
        expect(e.perPersonMinor).toBe(2_401_200);
      } finally { await dropRules(fee.id, peak.id, disc.id, tax.id); }
    });
    it("a fixed rule in another currency is never applied (currencies are never mixed)", async () => {
      const usd = await mkRule({ name: "Dollar fee", kind: "fee", calc: "fixed", percentBp: null, amountMinor: 999, currencyCode: "USD" });
      try {
        const { estimate: e } = await previewTrip(plan());
        expect(e.charges).toEqual([]);
        expect(e.grandTotalMinor).toBe(4_000_000);
      } finally { await dropRules(usd.id); }
    });
    it("a rule outside its valid dates does not apply", async () => {
      const expired = await mkRule({ name: "Old tax", kind: "tax", validTo: day(-1) });
      const future = await mkRule({ name: "Future tax", kind: "tax", validFrom: day(100) });
      try { expect((await previewTrip(plan())).estimate.taxes).toEqual([]); } finally { await dropRules(expired.id, future.id); }
    });

    it("discount codes: valid (any case), unknown, expired and not-yet-valid", async () => {
      const c = code("WELCOME");
      const promo = await mkRule({ name: "Welcome", kind: "discount", percentBp: 1000, code: c });
      const old = await mkRule({ name: "Old promo", kind: "discount", percentBp: 2000, code: code("OLD"), validTo: day(-1) });
      try {
        expect((await previewTrip(plan())).estimate.discounts).toEqual([]); // not applied without the code
        const ok = (await previewTrip(plan(), { code: ` ${c.toLowerCase()} ` })).estimate;
        expect(ok.codeStatus).toBe("applied");
        expect(ok.discounts[0]).toMatchObject({ name: "Welcome", amountMinor: 400_000, fromCode: true });
        expect(ok.grandTotalMinor).toBe(3_600_000);
        for (const bad of ["NOPE", code("OLD")]) {
          const e = (await previewTrip(plan(), { code: bad })).estimate; // an unusable code never throws on preview
          expect(e.codeStatus, bad).toBe("invalid");
          expect(e.grandTotalMinor).toBe(4_000_000);
        }
      } finally { await dropRules(promo.id, old.id); }
    });

    it("saving an inquiry stores the total WITH fees, discount and tax, and a snapshot of every line", async () => {
      const c = code("SAVE");
      const promo = await mkRule({ name: "Save", kind: "discount", percentBp: 1000, code: c });
      const peak = await mkRule({ name: "Peak", kind: "surcharge", percentBp: 1000, appliesTo: ["accommodation"], seasonId: ids.season });
      const tax = await mkRule({ name: "GST", kind: "tax", percentBp: 1600 });
      try {
        // peak 300,000; gross 4,300,000; discount 10% x 4,000,000 = 400,000; net 3,900,000; tax 624,000; total 4,524,000
        const res = await submitTripInquiry({ plan: plan(), fullName: `${tag} Price Payer`, phone: phone(60), discountCode: c, idempotencyKey: uuid(), website: "" });
        expect(res.estimatedTotalMinor).toBe(4_524_000);
        const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
        expect(inq.estimatedTotalMinor).toBe(4_524_000);
        const [snap] = await db.select().from(s.inquiryPriceSnapshots).where(eq(s.inquiryPriceSnapshots.inquiryId, inq.id));
        expect(snap.grandTotalMinor).toBe(4_524_000);
        const b = snap.breakdown as { estimate: { priceKind: string; discounts: { name: string }[]; charges: { name: string }[]; taxes: { amountMinor: number }[] }; discountCode: string };
        expect(b.estimate.priceKind).toBe("estimate");
        expect(b.estimate.discounts.map((d) => d.name)).toEqual(["Save"]);
        expect(b.estimate.charges.map((d) => d.name)).toEqual(["Peak"]);
        expect(b.estimate.taxes[0].amountMinor).toBe(624_000);
        expect(b.discountCode).toBe(c);
        // the customer's estimate is not a quotation: nothing was written to the quotations table
        expect(await db.select().from(s.quotations).where(eq(s.quotations.inquiryId, inq.id))).toHaveLength(0);
      } finally { await dropRules(promo.id, peak.id, tax.id); }
    });

    it("an invalid discount code stops the submission with a field error and saves nothing", async () => {
      const before = (await db.select().from(s.customTourInquiries)).length;
      const err = await submitTripInquiry({ plan: plan(), fullName: `${tag} Bad Code`, phone: phone(61), discountCode: "NOT-A-CODE", idempotencyKey: uuid(), website: "" }).catch((e) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).fieldErrors?.discountCode).toBeTruthy();
      expect((await db.select().from(s.customTourInquiries)).length).toBe(before);
    });
  });
});

describe("duplicate protection", () => {
  const phones = new Map<number, string>(); // one number per customer for the whole test (phone() changes with the clock)
  const phoneFor = (n: number) => phones.get(n) ?? phones.set(n, phone(70 + n)).get(n)!;
  const dupPayload = (n: number, over: Record<string, unknown> = {}, p: unknown = plan()) => ({ plan: p, fullName: `${tag} Dup ${n}`, phone: phoneFor(n), idempotencyKey: uuid(), website: "", ...over });

  it("the same customer cannot open the same trip twice; the message does not reveal the existing reference", async () => {
    const first = await submitTripInquiry(dupPayload(1));
    const err = await submitTripInquiry(dupPayload(1)).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("CONFLICT");
    expect((err as AppError).message).toMatch(/already have an open inquiry for this trip/);
    expect((err as AppError).message).not.toContain(first.reference);
    expect((err as AppError).message).not.toMatch(/MTT-/);
  });
  it("punctuation in the phone number does not get around it", async () => {
    const n = phoneFor(2);
    await submitTripInquiry(dupPayload(2));
    const err = await submitTripInquiry(dupPayload(2, { phone: `${n.slice(0, 4)}-${n.slice(4)}` })).catch((e) => e);
    expect((err as AppError).code).toBe("CONFLICT");
  });
  it("a different discount code, name or email does not make it a different trip", async () => {
    await submitTripInquiry(dupPayload(3));
    const err = await submitTripInquiry(dupPayload(3, { fullName: `${tag} Other Name`, email: "x@y.test", specialRequirements: "different note" })).catch((e) => e);
    expect((err as AppError).code).toBe("CONFLICT");
  });
  it("a different trip from the same customer, and the same trip from a different customer, are both fine", async () => {
    await submitTripInquiry(dupPayload(4));
    await expect(submitTripInquiry(dupPayload(4, {}, plan({ adults: 1, stays: [] })))).resolves.toMatchObject({ duplicate: false });
    await expect(submitTripInquiry(dupPayload(5))).resolves.toMatchObject({ duplicate: false });
  });
  it("is airtight under parallel requests: 6 simultaneous submissions of the same trip (different keys) make exactly one inquiry", async () => {
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => submitTripInquiry(dupPayload(6))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(5);
    for (const r of rejected) expect((r.reason as AppError).code).toBe("CONFLICT");
    const rows = await db.select().from(s.customTourInquiries).innerJoin(s.customers, eq(s.customers.id, s.customTourInquiries.customerId)).where(eq(s.customers.fullName, `${tag} Dup 6`));
    expect(rows).toHaveLength(1);
  });
  it("once the first inquiry is closed (cancelled) the customer may send the same trip again; the fingerprint is stored", async () => {
    const first = await submitTripInquiry(dupPayload(7));
    const [row] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, first.reference));
    expect(row.planFingerprint).toMatch(/^[0-9a-f]{64}$/);
    await expect(submitTripInquiry(dupPayload(7))).rejects.toBeInstanceOf(AppError);
    await changeInquiryStatus(admin, row.id, "cancelled");
    await expect(submitTripInquiry(dupPayload(7))).resolves.toMatchObject({ duplicate: false });
  });
  it("retrying with the SAME idempotency key still returns the original result (not a duplicate error)", async () => {
    const p = dupPayload(8);
    const a = await submitTripInquiry(p);
    const b = await submitTripInquiry(p);
    expect(b).toMatchObject({ reference: a.reference, duplicate: true });
  });
});

const admin: Actor = { id: null, label: `${tag} tester`, permissions: ["bookings:assign", "bookings:update"] };
const readOnly: Actor = { id: null, label: `${tag} viewer`, permissions: ["bookings:assign", "bookings:read"] };

describe("custom inquiry statuses (service)", () => {
  async function newInquiry(n: number) {
    const res = await submitTripInquiry({ plan: plan(), fullName: `${tag} Status ${n}`, phone: phone(80 + n), idempotencyKey: uuid(), website: "" });
    const [row] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, res.reference));
    return row;
  }
  const statusOf = async (id: string) => (await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.id, id)))[0].status;
  const audits = (id: string) => db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));

  it("a new inquiry starts as New Inquiry", async () => expect((await newInquiry(0)).status).toBe("new_inquiry"));

  it("walks the whole life cycle, writing an audit entry for each move and keeping an internal note", async () => {
    const inq = await newInquiry(1);
    for (const to of ["pending_review", "contacted", "quotation_sent", "confirmed", "completed"] as const) {
      const row = await changeInquiryStatus(admin, inq.id, to, to === "contacted" ? { note: "Called the customer, wants a quote" } : {});
      expect(row.status).toBe(to);
    }
    const log = await audits(inq.id);
    expect(log.map((a) => a.action).sort()).toEqual(["inquiry.completed", "inquiry.confirmed", "inquiry.contacted", "inquiry.pending_review", "inquiry.quotation_sent"]);
    expect(log.every((a) => a.entityType === "custom_inquiry" && a.actorLabel === admin.label)).toBe(true);
    const notes = await db.select().from(s.internalNotes).where(eq(s.internalNotes.entityId, inq.id));
    expect(notes.map((n) => n.body)).toEqual(["Called the customer, wants a quote"]);
  });
  it("refuses a move that skips the process (cannot confirm before a quotation was sent) and changes nothing", async () => {
    const inq = await newInquiry(2);
    const err = await changeInquiryStatus(admin, inq.id, "confirmed").catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("CONFLICT");
    expect(await statusOf(inq.id)).toBe("new_inquiry");
    expect(await audits(inq.id)).toHaveLength(0);
  });
  it("cancelled and completed are final", async () => {
    const inq = await newInquiry(3);
    await changeInquiryStatus(admin, inq.id, "cancelled");
    for (const to of ["contacted", "new_inquiry", "confirmed", "pending_review"] as const) {
      await expect(changeInquiryStatus(admin, inq.id, to)).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(await statusOf(inq.id)).toBe("cancelled");
  });
  it("only staff with the permission can change a status, and nothing is written otherwise", async () => {
    const inq = await newInquiry(4);
    await expect(changeInquiryStatus(readOnly, inq.id, "contacted")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(changeInquiryStatus({ id: null, label: "nobody", permissions: [] }, inq.id, "contacted")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await statusOf(inq.id)).toBe("new_inquiry");
    await expect(changeInquiryStatus({ id: null, label: "owner", permissions: ["*"] }, inq.id, "contacted")).resolves.toMatchObject({ status: "contacted" });
  });
  it("unknown inquiry and unknown status are reported clearly", async () => {
    await expect(changeInquiryStatus(admin, uuid(), "contacted")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const inq = await newInquiry(5);
    await expect(changeInquiryStatus(admin, inq.id, "teleported" as never)).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("setting the same status again is harmless and writes no extra audit entry", async () => {
    const inq = await newInquiry(6);
    await changeInquiryStatus(admin, inq.id, "contacted");
    await changeInquiryStatus(admin, inq.id, "contacted");
    expect(await audits(inq.id)).toHaveLength(1);
  });
  it("two staff members clicking at the same moment: one change, one audit entry, no error", async () => {
    const inq = await newInquiry(7);
    await changeInquiryStatus(admin, inq.id, "contacted");
    await changeInquiryStatus(admin, inq.id, "quotation_sent");
    const results = await Promise.allSettled([changeInquiryStatus(admin, inq.id, "confirmed"), changeInquiryStatus(admin, inq.id, "confirmed"), changeInquiryStatus(admin, inq.id, "confirmed")]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await statusOf(inq.id)).toBe("confirmed");
    expect((await audits(inq.id)).filter((a) => a.action === "inquiry.confirmed")).toHaveLength(1);
  });
  it("the database itself only accepts the seven statuses", async () => {
    const inq = await newInquiry(8);
    const err = await db.update(s.customTourInquiries).set({ status: "maybe" }).where(eq(s.customTourInquiries.id, inq.id)).then(() => null, (e) => e);
    expect((err as { cause?: { code?: string }; code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code).toBe("23514");
  });
});
