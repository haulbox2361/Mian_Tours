import { describe, expect, it } from "vitest";
import {
  buildItinerary, buildPlanWhatsAppMessage, defaultRooms, defaultServiceQuantity, defaultVehicleCount, hotelFromPrice, isRealIsoDate,
  maxServiceQuantity, nightSchedule, nightsBetween, normalizePlan, pickRate, stepForPath, suggestNights, validatePlan, vehicleModels,
  type PlannerCatalog, type TripPlan,
} from "@/lib/planner";
import { estimatePlan } from "@/lib/planner-estimate";
import { whatsappLink } from "@/lib/whatsapp";

// Valid v4-shaped UUIDs so the same objects also pass the zod schema.
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ID = {
  city: u(1), naran: u(10), hunza: u(11), skardu: u(12),
  hotelN: u(20), hotelH: u(21), roomNDouble: u(30), roomNFamily: u(31), roomH: u(32),
  suv: u(40), coaster: u(41), landCruiser: u(42), jeep: u(43),
  breakfast: u(50), guide: u(51), airport: u(52), hunzaOnly: u(53), adventure: u(54),
  summer: u(60), peak: u(61),
};

const catalog: PlannerCatalog = {
  currency: "PKR",
  cities: [{ id: ID.city, name: "Lahore" }],
  destinations: [
    { id: ID.naran, slug: "naran", name: "Naran", summary: null, coverImageUrl: null, attractions: ["Lake Saiful Muluk", "Lalazar", "Babusar Top"] },
    { id: ID.hunza, slug: "hunza", name: "Hunza", summary: null, coverImageUrl: null, attractions: ["Baltit Fort"] },
    { id: ID.skardu, slug: "skardu", name: "Skardu", summary: null, coverImageUrl: null, attractions: [] },
  ],
  hotels: [
    {
      id: ID.hotelN, name: "Naran Inn", destinationId: ID.naran, category: "standard", starRating: 3, description: null, amenities: [], coverImageUrl: null, images: [],
      rooms: [
        { id: ID.roomNDouble, name: "Double", description: null, maxOccupancy: 2, bedConfiguration: null, imageUrl: null, rates: [{ seasonId: null, priceMinor: 1_000_000 }, { seasonId: ID.summer, priceMinor: 1_400_000 }] },
        { id: ID.roomNFamily, name: "Family", description: null, maxOccupancy: 4, bedConfiguration: null, imageUrl: null, rates: [{ seasonId: null, priceMinor: 1_800_000 }] },
      ],
    },
    {
      id: ID.hotelH, name: "Hunza Lodge", destinationId: ID.hunza, category: "guest_house", starRating: null, description: null, amenities: [], coverImageUrl: null, images: [],
      rooms: [{ id: ID.roomH, name: "Twin", description: null, maxOccupancy: 2, bedConfiguration: null, imageUrl: null, rates: [{ seasonId: null, priceMinor: 700_000 }] }],
    },
  ],
  vehicles: [
    { id: ID.suv, name: "SUV", vehicleType: "suv", description: null, passengerCapacity: 6, luggageCapacity: 4, imageUrl: null, rates: [
      { model: "per_day", seasonId: null, priceMinor: 2_000_000 }, { model: "per_day", seasonId: ID.summer, priceMinor: 2_500_000 }, { model: "per_trip", seasonId: null, priceMinor: 9_000_000 }, { model: "per_km", seasonId: null, priceMinor: 9_000 },
    ] },
    { id: ID.coaster, name: "Coaster", vehicleType: "coaster", description: null, passengerCapacity: 22, luggageCapacity: 20, imageUrl: null, rates: [{ model: "per_day", seasonId: null, priceMinor: 5_000_000 }] },
    { id: ID.landCruiser, name: "Land Cruiser", vehicleType: "land_cruiser", description: null, passengerCapacity: 6, luggageCapacity: 4, imageUrl: null, rates: [{ model: "custom_quote", seasonId: null, priceMinor: null }] },
  ],
  services: [
    { id: ID.breakfast, name: "Breakfast", category: "breakfast", description: null, pricingUnit: "per_person", destinationId: null, rates: [{ seasonId: null, priceMinor: 80_000 }] },
    { id: ID.guide, name: "Tour guide", category: "guide", description: null, pricingUnit: "per_day", destinationId: null, rates: [{ seasonId: null, priceMinor: 500_000 }, { seasonId: ID.summer, priceMinor: 600_000 }] },
    { id: ID.airport, name: "Airport transfer", category: "airport_transfer", description: null, pricingUnit: "per_trip", destinationId: null, rates: [{ seasonId: null, priceMinor: 400_000 }] },
    { id: ID.hunzaOnly, name: "Hunza jeep safari", category: "adventure", description: null, pricingUnit: "per_unit", destinationId: ID.hunza, rates: [{ seasonId: null, priceMinor: 300_000 }] },
  ],
  seasons: [
    { id: ID.summer, name: "Summer", startDate: "2027-06-01", endDate: "2027-08-31", priority: 10 },
    { id: ID.peak, name: "Peak", startDate: "2027-07-01", endDate: "2027-07-15", priority: 20 },
  ],
};

const TODAY = "2027-05-01";
const basePlan = (over: Partial<TripPlan> = {}): TripPlan => ({
  departureCity: ID.city, departureDate: "2027-05-10", returnDate: "2027-05-14", adults: 2, children: 0,
  stops: [{ destinationId: ID.naran, nights: 2 }, { destinationId: ID.hunza, nights: 2 }],
  stays: [], vehicle: null, services: [], ...over,
});
const issues = (plan: TripPlan) => validatePlan(plan, catalog, TODAY);
const paths = (plan: TripPlan) => issues(plan).map((i) => i.path);

describe("dates and nights", () => {
  it("recognises only real calendar dates", () => {
    expect(isRealIsoDate("2027-02-28")).toBe(true);
    expect(isRealIsoDate("2027-02-30")).toBe(false);
    expect(isRealIsoDate("2027-13-01")).toBe(false);
    expect(isRealIsoDate("27-01-01")).toBe(false);
    expect(isRealIsoDate("")).toBe(false);
  });
  it("counts nights across month and year ends", () => {
    expect(nightsBetween("2027-05-10", "2027-05-14")).toBe(4);
    expect(nightsBetween("2027-12-30", "2028-01-02")).toBe(3);
    expect(nightsBetween("2028-02-28", "2028-03-01")).toBe(2); // leap year
  });
  it("splits nights evenly, earliest stops get the remainder, never negative", () => {
    expect(suggestNights(4, 2)).toEqual([2, 2]);
    expect(suggestNights(5, 3)).toEqual([2, 2, 1]);
    expect(suggestNights(2, 3)).toEqual([1, 1, 0]);
    expect(suggestNights(0, 2)).toEqual([0, 0]);
    expect(suggestNights(-3, 2)).toEqual([0, 0]);
    expect(suggestNights(3, 0)).toEqual([]);
  });
  it("builds one entry per night in destination order", () => {
    const s = nightSchedule(basePlan());
    expect(s).toEqual([
      { date: "2027-05-10", stopIndex: 0 }, { date: "2027-05-11", stopIndex: 0 },
      { date: "2027-05-12", stopIndex: 1 }, { date: "2027-05-13", stopIndex: 1 },
    ]);
  });
});

describe("pickRate (seasonal pricing)", () => {
  const rates = [{ seasonId: null, priceMinor: 100 }, { seasonId: ID.summer, priceMinor: 140 }, { seasonId: ID.peak, priceMinor: 200 }];
  it("uses the base rate outside every season", () => expect(pickRate(rates, catalog.seasons, "2027-05-31")?.priceMinor).toBe(100));
  it("season boundaries are inclusive", () => {
    expect(pickRate(rates, catalog.seasons, "2027-06-01")?.priceMinor).toBe(140);
    expect(pickRate(rates, catalog.seasons, "2027-08-31")?.priceMinor).toBe(140);
    expect(pickRate(rates, catalog.seasons, "2027-09-01")?.priceMinor).toBe(100);
  });
  it("the highest-priority overlapping season wins", () => expect(pickRate(rates, catalog.seasons, "2027-07-10")?.priceMinor).toBe(200));
  it("a season without a rate for this item falls back to the next season, then base", () => {
    const only = [{ seasonId: null, priceMinor: 100 }, { seasonId: ID.summer, priceMinor: 140 }];
    expect(pickRate(only, catalog.seasons, "2027-07-10")?.priceMinor).toBe(140); // peak has no rate, summer does
    expect(pickRate([{ seasonId: null, priceMinor: 100 }], catalog.seasons, "2027-07-10")?.priceMinor).toBe(100);
  });
  it("returns undefined when nothing applies", () => expect(pickRate([{ seasonId: ID.summer, priceMinor: 1 }], catalog.seasons, "2027-05-01")).toBeUndefined());
});

describe("validatePlan", () => {
  it("accepts a valid minimal plan (everything optional is optional)", () => expect(issues(basePlan())).toEqual([]));

  it("destinations: required, unique, must exist", () => {
    expect(paths(basePlan({ stops: [] }))).toContain("stops");
    expect(paths(basePlan({ stops: [{ destinationId: ID.naran, nights: 2 }, { destinationId: ID.naran, nights: 2 }] }))).toContain("stops");
    expect(paths(basePlan({ stops: [{ destinationId: u(999), nights: 4 }] }))).toContain("stops");
  });
  it("dates: not in the past, return not before departure, max length", () => {
    expect(paths(basePlan({ departureDate: "2027-04-30", returnDate: "2027-05-04", stops: [{ destinationId: ID.naran, nights: 4 }] }))).toContain("trip.dates");
    expect(paths(basePlan({ returnDate: "2027-05-09" }))).toContain("trip.dates");
    expect(paths(basePlan({ returnDate: "2027-09-10" }))).toContain("trip.dates");
    expect(paths(basePlan({ departureDate: "", returnDate: "" }))).toContain("trip.dates");
  });
  it("a same-day trip (0 nights) is allowed", () => {
    expect(issues(basePlan({ returnDate: "2027-05-10", stops: [{ destinationId: ID.naran, nights: 0 }, { destinationId: ID.hunza, nights: 0 }] }))).toEqual([]);
  });
  it("nights must add up to the trip length", () => {
    expect(paths(basePlan({ stops: [{ destinationId: ID.naran, nights: 1 }, { destinationId: ID.hunza, nights: 2 }] }))).toContain("trip.nights");
  });
  it("departure city must be a known departure city; travellers within limits", () => {
    expect(paths(basePlan({ departureCity: u(777) }))).toContain("trip.departureCity");
    expect(paths(basePlan({ adults: 40, children: 40 }))).toContain("trip.travellers");
  });

  describe("accommodation", () => {
    const stay = (rooms: { roomTypeId: string; quantity: number }[], destinationId = ID.naran, hotelId = ID.hotelN) => ({ destinationId, hotelId, rooms });
    it("accepts rooms that sleep everyone", () => expect(issues(basePlan({ adults: 3, stays: [stay([{ roomTypeId: ID.roomNFamily, quantity: 1 }])] }))).toEqual([]));
    it("rejects rooms that are too small", () => {
      const i = issues(basePlan({ adults: 3, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] }));
      expect(i[0].path).toBe(`stays.${ID.naran}`);
      expect(i[0].message).toMatch(/sleep 2.*travelling with 3/);
    });
    it("counts children toward occupancy", () => {
      expect(paths(basePlan({ adults: 2, children: 2, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] }))).toContain(`stays.${ID.naran}`);
    });
    it("rejects more rooms than travellers", () => {
      expect(paths(basePlan({ adults: 2, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 3 }])] }))).toContain(`stays.${ID.naran}`);
    });
    it("rejects a hotel from another destination, an unknown room, duplicate stays, and stays on 0-night stops", () => {
      expect(paths(basePlan({ stays: [stay([{ roomTypeId: ID.roomH, quantity: 1 }], ID.naran, ID.hotelH)] }))).toContain(`stays.${ID.naran}`);
      expect(paths(basePlan({ stays: [stay([{ roomTypeId: u(888), quantity: 1 }])] }))).toContain(`stays.${ID.naran}`);
      expect(paths(basePlan({ stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }]), stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] }))).toContain(`stays.${ID.naran}`);
      expect(paths(basePlan({ stops: [{ destinationId: ID.naran, nights: 4 }, { destinationId: ID.hunza, nights: 0 }], stays: [stay([{ roomTypeId: ID.roomH, quantity: 1 }], ID.hunza, ID.hotelH)] }))).toContain(`stays.${ID.hunza}`);
    });
    it("rejects a stay for a destination that is not on the trip", () => {
      expect(paths(basePlan({ stops: [{ destinationId: ID.naran, nights: 4 }], stays: [stay([{ roomTypeId: ID.roomH, quantity: 1 }], ID.hunza, ID.hotelH)] }))).toContain(`stays.${ID.hunza}`);
    });
  });

  describe("transport", () => {
    it("accepts a vehicle that carries everyone", () => expect(issues(basePlan({ adults: 4, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 } }))).toEqual([]));
    it("rejects a vehicle that is too small, but accepts two of them", () => {
      expect(paths(basePlan({ adults: 8, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 } }))).toContain("vehicle");
      expect(issues(basePlan({ adults: 8, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 2 } }))).toEqual([]);
    });
    it("rejects a pricing model the vehicle does not offer, and unknown vehicles", () => {
      expect(paths(basePlan({ vehicle: { vehicleId: ID.coaster, pricingModel: "per_trip", count: 1 } }))).toContain("vehicle");
      expect(paths(basePlan({ vehicle: { vehicleId: u(555), pricingModel: "per_day", count: 1 } }))).toContain("vehicle");
    });
  });

  describe("services", () => {
    it("accepts valid services", () => expect(issues(basePlan({ services: [{ serviceId: ID.breakfast, quantity: 5 }, { serviceId: ID.airport, quantity: 2 }] }))).toEqual([]));
    it("per-day and per-person services cannot exceed the trip's days", () => {
      expect(paths(basePlan({ services: [{ serviceId: ID.breakfast, quantity: 6 }] }))).toContain(`services.${ID.breakfast}`); // 5 days
      expect(paths(basePlan({ services: [{ serviceId: ID.guide, quantity: 6 }] }))).toContain(`services.${ID.guide}`);
    });
    it("destination-specific services need that destination on the trip", () => {
      expect(issues(basePlan({ services: [{ serviceId: ID.hunzaOnly, quantity: 1 }] }))).toEqual([]);
      expect(paths(basePlan({ stops: [{ destinationId: ID.naran, nights: 4 }], services: [{ serviceId: ID.hunzaOnly, quantity: 1 }] }))).toContain(`services.${ID.hunzaOnly}`);
    });
    it("rejects unknown and duplicated services", () => {
      expect(paths(basePlan({ services: [{ serviceId: u(444), quantity: 1 }] }))).toContain(`services.${u(444)}`);
      expect(paths(basePlan({ services: [{ serviceId: ID.guide, quantity: 1 }, { serviceId: ID.guide, quantity: 1 }] }))).toContain(`services.${ID.guide}`);
    });
  });

  it("maps issue paths to screens", () => {
    expect([stepForPath("stops"), stepForPath("trip.dates"), stepForPath(`stays.${ID.naran}`), stepForPath("vehicle"), stepForPath("services.x"), stepForPath("fullName")]).toEqual([1, 2, 3, 4, 5, 8]);
  });
});

describe("estimatePlan (integer minor units, one currency)", () => {
  const stay = (rooms: { roomTypeId: string; quantity: number }[], destinationId = ID.naran, hotelId = ID.hotelN) => ({ destinationId, hotelId, rooms });

  it("accommodation = rooms × nights × nightly rate", () => {
    const e = estimatePlan(basePlan({ adults: 2, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] }), catalog);
    expect(e.lines).toHaveLength(1);
    expect(e.lines[0]).toMatchObject({ group: "accommodation", quantity: 1, units: 2, unitPriceMinor: 1_000_000, totalMinor: 2_000_000 });
    expect(e.subtotals.accommodation).toBe(2_000_000);
    expect(e.grandTotalMinor).toBe(2_000_000);
    expect(e.perPersonMinor).toBe(1_000_000);
  });
  it("multiplies by room count and mixes room types", () => {
    const e = estimatePlan(basePlan({ adults: 5, stays: [stay([{ roomTypeId: ID.roomNFamily, quantity: 1 }, { roomTypeId: ID.roomNDouble, quantity: 1 }])] }), catalog);
    expect(e.subtotals.accommodation).toBe(2 * 1_800_000 + 2 * 1_000_000);
  });
  it("prices each night at the rate for its own date (season boundary splits the stay)", () => {
    // Nights 31 May and 1 June: base then summer.
    const plan = basePlan({ departureDate: "2027-05-31", returnDate: "2027-06-02", stops: [{ destinationId: ID.naran, nights: 2 }], stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] });
    const line = estimatePlan(plan, catalog).lines[0];
    expect(line.parts).toEqual([{ units: 1, unitPriceMinor: 1_000_000 }, { units: 1, unitPriceMinor: 1_400_000 }]);
    expect(line.unitPriceMinor).toBeNull(); // mixed rates: no single unit price
    expect(line.totalMinor).toBe(2_400_000);
  });
  it("seasonal nights are assigned to the right destination", () => {
    // Naran nights 30 and 31 May (base); Hunza nights 1 and 2 June (Hunza has no seasonal rate).
    const plan = basePlan({ departureDate: "2027-05-30", returnDate: "2027-06-03", stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }]), stay([{ roomTypeId: ID.roomH, quantity: 1 }], ID.hunza, ID.hotelH)] });
    const e = estimatePlan(plan, catalog);
    expect(e.lines[0].totalMinor).toBe(2_000_000);
    expect(e.lines[1].totalMinor).toBe(1_400_000);
  });

  it("vehicle per day: rate for each trip day, times vehicle count", () => {
    const e = estimatePlan(basePlan({ adults: 4, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 } }), catalog);
    expect(e.lines[0]).toMatchObject({ group: "transport", units: 5, totalMinor: 5 * 2_000_000, needsQuote: false });
    const two = estimatePlan(basePlan({ adults: 8, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 2 } }), catalog);
    expect(two.subtotals.transport).toBe(2 * 5 * 2_000_000);
  });
  it("vehicle per day uses seasonal day rates", () => {
    const plan = basePlan({ departureDate: "2027-05-31", returnDate: "2027-06-02", stops: [{ destinationId: ID.naran, nights: 2 }], adults: 2, vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 } });
    expect(estimatePlan(plan, catalog).subtotals.transport).toBe(2_000_000 + 2_500_000 + 2_500_000);
  });
  it("vehicle per trip is a single charge", () => {
    expect(estimatePlan(basePlan({ adults: 2, vehicle: { vehicleId: ID.suv, pricingModel: "per_trip", count: 1 } }), catalog).subtotals.transport).toBe(9_000_000);
  });
  it("per-km and custom-quote vehicles are NOT priced; the estimate says so and excludes them", () => {
    for (const [vehicleId, pricingModel] of [[ID.suv, "per_km"], [ID.landCruiser, "custom_quote"]] as const) {
      const e = estimatePlan(basePlan({ adults: 2, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])], vehicle: { vehicleId, pricingModel, count: 1 } }), catalog);
      const v = e.lines.find((l) => l.group === "transport")!;
      expect(v).toMatchObject({ totalMinor: null, unitPriceMinor: null, needsQuote: true });
      expect(e.hasQuoteItems).toBe(true);
      expect(e.quoteNotes).toHaveLength(1);
      expect(e.grandTotalMinor).toBe(2_000_000); // only the hotel
    }
  });

  it("services: per-person × travellers × times; per-day; per-trip; meals are their own group", () => {
    const e = estimatePlan(basePlan({ adults: 2, children: 1, services: [
      { serviceId: ID.breakfast, quantity: 4 }, { serviceId: ID.guide, quantity: 3 }, { serviceId: ID.airport, quantity: 2 }, { serviceId: ID.hunzaOnly, quantity: 2 },
    ] }), catalog);
    const by = Object.fromEntries(e.lines.map((l) => [l.label, l]));
    expect(by["Breakfast"]).toMatchObject({ group: "meals", quantity: 3, units: 4, totalMinor: 3 * 4 * 80_000 });
    expect(by["Tour guide"]).toMatchObject({ group: "services", totalMinor: 3 * 500_000 });
    expect(by["Airport transfer"].totalMinor).toBe(2 * 400_000);
    expect(by["Hunza jeep safari"].totalMinor).toBe(2 * 300_000);
    expect(e.subtotals.meals).toBe(960_000);
    expect(e.subtotals.services).toBe(1_500_000 + 800_000 + 600_000);
    expect(e.grandTotalMinor).toBe(Object.values(e.subtotals).reduce((a, b) => a + b, 0));
  });
  it("service rates follow the season of the departure date", () => {
    const plan = basePlan({ departureDate: "2027-06-10", returnDate: "2027-06-12", stops: [{ destinationId: ID.naran, nights: 2 }], services: [{ serviceId: ID.guide, quantity: 3 }] });
    expect(estimatePlan(plan, catalog).subtotals.services).toBe(3 * 600_000);
  });

  it("per-person cost rounds half up in whole minor units", () => {
    // 1 room × 2 nights at 1,000,000 = 2,000,000 for 3 travellers (family room needed? use 1 family room = 3,600,000)
    const e3 = estimatePlan(basePlan({ adults: 3, stays: [stay([{ roomTypeId: ID.roomNFamily, quantity: 1 }])] }), catalog);
    expect(e3.grandTotalMinor).toBe(3_600_000);
    expect(e3.perPersonMinor).toBe(1_200_000);
    const odd = estimatePlan(basePlan({ adults: 2, services: [{ serviceId: ID.airport, quantity: 1 }, { serviceId: ID.hunzaOnly, quantity: 1 }] }), catalog); // 700_000 / 2
    expect(odd.perPersonMinor).toBe(350_000);
    const half = estimatePlan(basePlan({ adults: 2, vehicle: { vehicleId: ID.suv, pricingModel: "per_km", count: 1 }, services: [{ serviceId: ID.airport, quantity: 1 }] }), catalog);
    expect(half.perPersonMinor).toBe(200_000);
  });
  it("rounds .5 up and .33 down exactly (no floating-point drift)", () => {
    const c: PlannerCatalog = { ...catalog, services: [{ ...catalog.services[2], rates: [{ seasonId: null, priceMinor: 101 }] }] };
    const two = estimatePlan(basePlan({ adults: 2, services: [{ serviceId: ID.airport, quantity: 1 }] }), c);
    expect(two.perPersonMinor).toBe(51); // 101 / 2 = 50.5 -> 51
    const three = estimatePlan(basePlan({ adults: 3, services: [{ serviceId: ID.airport, quantity: 1 }] }), c);
    expect(three.perPersonMinor).toBe(34); // 33.67 -> 34
  });
  it("an empty selection costs nothing and has no per-person figure", () => {
    const e = estimatePlan(basePlan(), catalog);
    expect(e.lines).toEqual([]);
    expect(e.grandTotalMinor).toBe(0);
    expect(e.perPersonMinor).toBeNull();
    expect(e.hasQuoteItems).toBe(false);
  });
  it("is deterministic and never reads prices from the plan", () => {
    const plan = basePlan({ adults: 2, stays: [stay([{ roomTypeId: ID.roomNDouble, quantity: 1 }])] });
    const tampered = { ...plan, priceMinor: 1, totalMinor: 1, stays: plan.stays.map((s) => ({ ...s, priceMinor: 1 })) } as unknown as TripPlan;
    expect(estimatePlan(tampered, catalog)).toEqual(estimatePlan(plan, catalog));
  });
});

describe("buildItinerary", () => {
  const stay = (destinationId: string, hotelId: string, roomTypeId: string) => ({ destinationId, hotelId, rooms: [{ roomTypeId, quantity: 1 }] });

  it("one day per trip day with correct dates, first day departs, last day returns", () => {
    const it = buildItinerary(basePlan(), catalog);
    expect(it.days).toHaveLength(5);
    expect(it.days.map((d) => d.date)).toEqual(["2027-05-10", "2027-05-11", "2027-05-12", "2027-05-13", "2027-05-14"]);
    expect(it.days[0].title).toBe("Depart Lahore for Naran");
    expect(it.days[4].title).toBe("Return to Lahore");
    expect(it.days[4].overnight).toBeNull();
  });
  it("shows the move between destinations on the right day, and overnight places", () => {
    const it = buildItinerary(basePlan(), catalog);
    expect(it.days[2].items[0]).toBe("Travel from Naran to Hunza.");
    expect(it.days.map((d) => d.overnight?.destination ?? null)).toEqual(["Naran", "Naran", "Hunza", "Hunza", null]);
  });
  it("names the chosen hotel and room count; says nothing when no hotel was chosen", () => {
    const it = buildItinerary(basePlan({ stays: [stay(ID.naran, ID.hotelN, ID.roomNDouble)] }), catalog);
    expect(it.days[0].overnight).toEqual({ destination: "Naran", hotel: "Naran Inn", rooms: 1 });
    expect(it.days[2].overnight).toEqual({ destination: "Hunza", hotel: null, rooms: 0 });
  });
  it("uses only the admin's attractions, never repeats one, and invents none", () => {
    const text = buildItinerary(basePlan(), catalog).days.flatMap((d) => d.items).join(" | ");
    const mentions = (s: string) => text.split(s).length - 1;
    expect(mentions("Lake Saiful Muluk")).toBe(1);
    expect(mentions("Baltit Fort")).toBe(1);
    expect(text).not.toMatch(/Skardu|Deosai|Fairy Meadows/); // not on the trip / not in the data
  });
  it("destinations with no attractions get a plain free-day line, not invented sights", () => {
    const plan = basePlan({ stops: [{ destinationId: ID.skardu, nights: 4 }] });
    const text = buildItinerary(plan, catalog).days.flatMap((d) => d.items).join(" | ");
    expect(text).toMatch(/free day to explore Skardu/);
  });
  it("contains no clock times and always carries the 'suggested, not confirmed' disclaimer", () => {
    const it = buildItinerary(basePlan({ vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 }, services: [{ serviceId: ID.guide, quantity: 2 }] }), catalog);
    const all = JSON.stringify(it.days);
    expect(all).not.toMatch(/\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(am|pm)\b/i);
    expect(it.disclaimer).toMatch(/suggested plan, not a confirmed booking/);
    expect(it.summary).toEqual(["Transport requested: 1 × SUV.", "Service requested: Tour guide."]);
  });
  it("passes through 0-night stops without an overnight stay and says so", () => {
    const plan = basePlan({ stops: [{ destinationId: ID.naran, nights: 2 }, { destinationId: ID.hunza, nights: 0 }, { destinationId: ID.skardu, nights: 2 }] });
    const it = buildItinerary(plan, catalog);
    const travel = it.days[2].items.join(" ");
    expect(travel).toMatch(/Travel from Naran to Skardu/);
    expect(travel).toMatch(/Passing through: Hunza/);
    expect(it.days.map((d) => d.overnight?.destination ?? null)).toEqual(["Naran", "Naran", "Skardu", "Skardu", null]);
  });
  it("handles a same-day trip", () => {
    const plan = basePlan({ returnDate: "2027-05-10", stops: [{ destinationId: ID.naran, nights: 0 }] });
    const it = buildItinerary(plan, catalog);
    expect(it.days).toHaveLength(1);
    expect(it.days[0].items.join(" ")).toMatch(/Passing through: Naran/);
  });
});

describe("planner helpers", () => {
  it("hotelFromPrice is the cheapest base nightly rate", () => expect(hotelFromPrice(catalog.hotels[0])).toBe(1_000_000));
  it("defaultRooms covers everyone, defaultVehicleCount rounds up", () => {
    expect(defaultRooms(catalog.hotels[0], 3)).toEqual([{ roomTypeId: ID.roomNDouble, quantity: 2 }]);
    expect(defaultVehicleCount(catalog.vehicles[0], 7)).toBe(2);
    expect(defaultVehicleCount(catalog.vehicles[0], 1)).toBe(1);
  });
  it("vehicleModels lists options in display order", () => {
    expect(vehicleModels(catalog.vehicles[0])).toEqual(["per_day", "per_trip", "per_km"]);
    expect(vehicleModels(catalog.vehicles[2])).toEqual(["custom_quote"]);
  });
  it("service quantity limits and defaults", () => {
    expect(maxServiceQuantity({ pricingUnit: "per_day" }, 5)).toBe(5);
    expect(maxServiceQuantity({ pricingUnit: "per_trip" }, 5)).toBe(10);
    expect(defaultServiceQuantity({ pricingUnit: "per_person", category: "breakfast" }, 5)).toBe(5);
    expect(defaultServiceQuantity({ pricingUnit: "per_trip", category: "bonfire" }, 5)).toBe(1);
  });
});

describe("normalizePlan", () => {
  it("re-splits nights when the trip gets longer or shorter", () => {
    const before = basePlan();
    const n = normalizePlan({ ...before, returnDate: "2027-05-16" }, catalog, before);
    expect(n.stops.map((s) => s.nights)).toEqual([3, 3]);
  });
  it("splits nights the first time valid dates appear", () => {
    const before = basePlan({ departureDate: "", returnDate: "", stops: [{ destinationId: ID.naran, nights: 0 }, { destinationId: ID.hunza, nights: 0 }] });
    const n = normalizePlan({ ...before, departureDate: "2027-05-10", returnDate: "2027-05-14" }, catalog, before);
    expect(n.stops.map((s) => s.nights)).toEqual([2, 2]);
  });
  it("REGRESSION: keeps the customer's own split, even a temporarily unbalanced one, when only nights are edited", () => {
    const before = basePlan();
    const edited = normalizePlan({ ...before, stops: [{ destinationId: ID.naran, nights: 3 }, { destinationId: ID.hunza, nights: 2 }] }, catalog, before);
    expect(edited.stops.map((s) => s.nights)).toEqual([3, 2]); // 5 of 4: shown to the customer as "1 too many", not silently reset
    const fixed = normalizePlan({ ...edited, stops: [{ destinationId: ID.naran, nights: 3 }, { destinationId: ID.hunza, nights: 1 }] }, catalog, edited);
    expect(fixed.stops.map((s) => s.nights)).toEqual([3, 1]);
    expect(validatePlan(fixed, catalog, TODAY)).toEqual([]);
  });
  it("reordering destinations keeps each destination's nights", () => {
    const before = basePlan({ stops: [{ destinationId: ID.naran, nights: 1 }, { destinationId: ID.hunza, nights: 3 }] });
    const n = normalizePlan({ ...before, stops: [before.stops[1], before.stops[0]] }, catalog, before);
    expect(n.stops).toEqual([{ destinationId: ID.hunza, nights: 3 }, { destinationId: ID.naran, nights: 1 }]);
  });
  it("adding or removing a destination re-splits nights across the new set", () => {
    const before = basePlan();
    const added = normalizePlan({ ...before, stops: [...before.stops, { destinationId: ID.skardu, nights: 0 }] }, catalog, before);
    expect(added.stops.map((s) => s.nights)).toEqual([2, 1, 1]);
    const removed = normalizePlan({ ...before, stops: [before.stops[0]] }, catalog, before);
    expect(removed.stops.map((s) => s.nights)).toEqual([4]);
  });
  it("without a previous plan, re-splits only when nights do not add up", () => {
    expect(normalizePlan(basePlan({ returnDate: "2027-05-16" }), catalog).stops.map((s) => s.nights)).toEqual([3, 3]);
    const own = basePlan({ stops: [{ destinationId: ID.naran, nights: 1 }, { destinationId: ID.hunza, nights: 3 }] });
    expect(normalizePlan(own, catalog).stops.map((s) => s.nights)).toEqual([1, 3]);
  });
  it("drops stays on destinations with no nights or no longer on the trip", () => {
    const stays = [{ destinationId: ID.naran, hotelId: ID.hotelN, rooms: [{ roomTypeId: ID.roomNDouble, quantity: 1 }] }, { destinationId: ID.hunza, hotelId: ID.hotelH, rooms: [{ roomTypeId: ID.roomH, quantity: 1 }] }];
    const n = normalizePlan(basePlan({ stops: [{ destinationId: ID.naran, nights: 4 }], stays }), catalog);
    expect(n.stays.map((s) => s.destinationId)).toEqual([ID.naran]);
  });
  it("drops services tied to a removed destination and clamps quantities to the new trip length", () => {
    const n = normalizePlan(basePlan({ returnDate: "2027-05-12", stops: [{ destinationId: ID.naran, nights: 2 }], services: [{ serviceId: ID.hunzaOnly, quantity: 1 }, { serviceId: ID.guide, quantity: 5 }] }), catalog);
    expect(n.services).toEqual([{ serviceId: ID.guide, quantity: 3 }]);
  });
  it("does not invent a split while the dates are incomplete", () => {
    const n = normalizePlan(basePlan({ departureDate: "", returnDate: "", stops: [{ destinationId: ID.naran, nights: 0 }] }), catalog);
    expect(n.stops).toEqual([{ destinationId: ID.naran, nights: 0 }]);
  });
});

describe("WhatsApp plan message", () => {
  const fmt = (s: string) => s;
  it("summarises the plan, encodes safely, never claims confirmation", () => {
    const plan = basePlan({ adults: 2, children: 1, stays: [{ destinationId: ID.naran, hotelId: ID.hotelN, rooms: [{ roomTypeId: ID.roomNFamily, quantity: 1 }] }], vehicle: { vehicleId: ID.suv, pricingModel: "per_day", count: 1 }, services: [{ serviceId: ID.guide, quantity: 2 }] });
    const msg = buildPlanWhatsAppMessage(plan, catalog, { reference: "MTT-C-2701-ABC234", customerName: "Ali & Sons", estimateText: "PKR 123", formatDate: fmt });
    expect(msg).toContain("Reference: MTT-C-2701-ABC234");
    expect(msg).toContain("Route: Lahore > Naran > Hunza");
    expect(msg).toContain("Travellers: 2 adults, 1 child");
    expect(msg).toContain("Stay in Naran: Naran Inn (1 x Family)");
    expect(msg).toContain("Transport: 1 x SUV");
    expect(msg).toContain("Estimated total (not final): PKR 123");
    expect(msg).not.toMatch(/confirmed/i);
    const link = whatsappLink("0300 1234567", msg)!;
    expect(link.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(decodeURIComponent(link.split("?text=")[1])).toBe(msg);
    expect(link).not.toContain("&Sons"); // ampersand is encoded
  });
  it("sounds different before and after sending", () => {
    expect(buildPlanWhatsAppMessage(basePlan(), catalog, { formatDate: fmt })).toMatch(/would like to plan/);
    expect(buildPlanWhatsAppMessage(basePlan(), catalog, { reference: "R", formatDate: fmt })).toMatch(/just sent/);
  });
});
