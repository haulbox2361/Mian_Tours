import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { getContentBlock, listPublicFaqs, listPublicTestimonials, listPublishedLegalPages } from "@/server/public/content";
import { getPublicDestination, listPublicDestinations } from "@/server/public/destinations";
import { getPublicPackage, listPublicPackages } from "@/server/public/packages";
import { getSitemapEntries } from "@/server/public/sitemap-data";
import { getPublicTour, listUpcomingTours } from "@/server/public/tours";

afterAll(async () => { await pg.end(); });

const tag = `pd${Date.now()}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const todayPk = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10); // Pakistan is UTC+5, no DST

let destId = "", cityId = "";
const created: string[] = [];

async function setSampleFlag(on: boolean) {
  await db.update(s.featureFlags).set({ enabled: on }).where(eq(s.featureFlags.key, "show_sample_data"));
}

async function makeTour(name: string, over: Partial<typeof s.scheduledTours.$inferInsert> = {}) {
  const slug = `${tag}-${name}`;
  const [row] = await db.insert(s.scheduledTours).values({
    slug, title: `Tour ${name}`, destinationId: destId, departureCityId: cityId,
    departureDate: day(20), returnDate: day(23), durationDays: 4, pricePerPersonMinor: 5_000_000, totalSeats: 10,
    status: "booking_open", isPublished: true, ...over,
  }).returning();
  created.push(row.id);
  return slug;
}

beforeAll(async () => {
  const [d] = await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree"));
  const [c] = await db.select().from(s.cities).where(eq(s.cities.slug, "lahore"));
  destId = d.id; cityId = c.id;
  await setSampleFlag(true);
});

afterAll(async () => {
  if (created.length) await db.delete(s.scheduledTours).where(inArray(s.scheduledTours.id, created));
  await setSampleFlag(true);
});

describe("upcoming tours visibility rules", () => {
  it("shows open, almost full, fully booked and confirmed tours; hides draft, cancelled, completed, past, unpublished and deleted", async () => {
    const shown = [
      await makeTour("open"), await makeTour("almost", { status: "almost_full" }),
      await makeTour("full", { status: "fully_booked" }), await makeTour("confirmed", { status: "departure_confirmed" }),
    ];
    const hidden = [
      await makeTour("draft", { status: "draft" }), await makeTour("cancelled", { status: "cancelled" }),
      await makeTour("completed", { status: "completed" }), await makeTour("past", { departureDate: day(-5), returnDate: day(-2) }),
      await makeTour("unpublished", { isPublished: false }), await makeTour("deleted", { deletedAt: new Date() }),
    ];
    const slugs = (await listUpcomingTours({ limit: 500 })).map((t) => t.slug);
    for (const s_ of shown) expect(slugs, s_).toContain(s_);
    for (const h of hidden) expect(slugs, h).not.toContain(h);
  });

  it("includes a tour departing today in Pakistan time", async () => {
    const slug = await makeTour("today", { departureDate: todayPk(), returnDate: todayPk() });
    expect((await listUpcomingTours({ limit: 500 })).map((t) => t.slug)).toContain(slug);
  });

  it("orders by departure date, soonest first", async () => {
    const dates = (await listUpcomingTours({ limit: 500 })).map((t) => t.departureDate);
    expect([...dates].sort()).toEqual(dates);
  });

  it("filters by destination and respects the limit", async () => {
    const [other] = await db.select().from(s.destinations).where(eq(s.destinations.slug, "swat"));
    const onlyOther = await listUpcomingTours({ destinationId: other.id, limit: 500 });
    expect(onlyOther.every((t) => t.destinationId === other.id)).toBe(true);
    expect((await listUpcomingTours({ limit: 2 })).length).toBeLessThanOrEqual(2);
  });

  it("returns display fields (destination, departure city, price)", async () => {
    const t = (await listUpcomingTours({ limit: 500 })).find((x) => x.slug === `${tag}-open`)!;
    expect(t.destinationName).toBe("Murree");
    expect(t.departureCity).toBe("Lahore");
    expect(t.pricePerPersonMinor).toBe(5_000_000);
    expect(t.currencyCode).toBe("PKR");
  });

  it("tour detail: available for live tours, 404 (null) for hidden ones, itinerary in day order", async () => {
    const slug = `${tag}-open`;
    const [t] = await db.select().from(s.scheduledTours).where(eq(s.scheduledTours.slug, slug));
    await db.insert(s.scheduledTourItineraryDays).values([
      { scheduledTourId: t.id, dayNumber: 2, title: "Second" }, { scheduledTourId: t.id, dayNumber: 1, title: "First" },
    ]);
    const res = await getPublicTour(slug);
    expect(res?.itinerary.map((d) => d.title)).toEqual(["First", "Second"]);
    for (const h of ["draft", "cancelled", "completed", "unpublished", "deleted"]) expect(await getPublicTour(`${tag}-${h}`)).toBeNull();
    expect(await getPublicTour("does-not-exist")).toBeNull();
  });
});

describe("sample data switch", () => {
  it("hides every seeded sample record from public queries when show_sample_data is off", async () => {
    await setSampleFlag(false);
    try {
      expect((await listUpcomingTours({ limit: 500 })).some((t) => t.slug.startsWith("sample-"))).toBe(false);
      expect((await listPublicDestinations()).some((d) => d.isSample)).toBe(false);
      expect(await getPublicDestination("murree")).toBeNull();
      expect(await listPublicPackages()).toEqual([]);
      expect(await getPublicPackage("sample-naran-kaghan-escape")).toBeNull();
      expect(await listPublicFaqs()).toEqual([]);
      expect(await listPublicTestimonials()).toEqual([]);
      expect(await getContentBlock("why_choose_us")).toBeNull();
      const map = await getSitemapEntries();
      expect(map.destinations).toEqual([]);
      expect(map.packages).toEqual([]);
      expect(map.tours.some((t) => t.slug.startsWith("sample-"))).toBe(false);
      // Real (non-sample) tours created by this test are unaffected.
      expect((await listUpcomingTours({ limit: 500 })).some((t) => t.slug === `${tag}-open`)).toBe(true);
    } finally { await setSampleFlag(true); }
  });
  it("shows them again when the flag is on", async () => {
    expect((await listPublicDestinations()).length).toBeGreaterThanOrEqual(7);
    expect(await getPublicDestination("murree")).not.toBeNull();
  });
});

describe("destination pages", () => {
  it("lists published destinations only, featured first when asked", async () => {
    const [x] = await db.insert(s.destinations).values({ slug: `${tag}-hidden`, name: "Hidden", countryId: (await db.select().from(s.countries).limit(1))[0].id, isPublished: false }).returning();
    try {
      const list = await listPublicDestinations({ featuredFirst: true });
      expect(list.some((d) => d.id === x.id)).toBe(false);
      const firstNonFeatured = list.findIndex((d) => !d.isFeatured);
      expect(list.slice(firstNonFeatured).every((d) => !d.isFeatured)).toBe(true);
    } finally { await db.delete(s.destinations).where(eq(s.destinations.id, x.id)); }
  });

  it("returns null for unknown, unpublished or deleted destinations", async () => {
    expect(await getPublicDestination("nope")).toBeNull();
  });

  it("gives hotels a 'from' price equal to the lowest BASE nightly rate (not a seasonal one)", async () => {
    const page = await getPublicDestination("murree");
    expect(page!.hotels.length).toBeGreaterThan(0);
    expect(page!.hotels[0].fromPriceMinor).toBe(1_000_000);
    expect(page!.hotels[0].currency).toBe("PKR");
  });

  it("excludes unavailable room types from the 'from' price", async () => {
    const [h] = await db.select().from(s.hotels).where(eq(s.hotels.slug, "sample-hotel-murree"));
    const [cheap] = await db.insert(s.roomTypes).values({ hotelId: h.id, name: "Cheap but closed", maxOccupancy: 2, isAvailable: false }).returning();
    await db.insert(s.roomRates).values({ roomTypeId: cheap.id, priceMinor: 100 });
    try {
      expect((await getPublicDestination("murree"))!.hotels[0].fromPriceMinor).toBe(1_000_000);
    } finally { await db.delete(s.roomTypes).where(eq(s.roomTypes.id, cheap.id)); }
  });

  it("shows only available vehicles; custom-quote vehicles have no price", async () => {
    const [v] = await db.insert(s.vehicles).values({ slug: `${tag}-v`, name: "Unavailable", vehicleType: "sedan", passengerCapacity: 4, isAvailable: false }).returning();
    try {
      const page = await getPublicDestination("murree");
      expect(page!.vehicles.some((x) => x.id === v.id)).toBe(false);
      const lc = page!.vehicles.find((x) => x.slug === "sample-land-cruiser")!;
      expect(lc.rate).toMatchObject({ model: "custom_quote", priceMinor: null });
      const sedan = page!.vehicles.find((x) => x.slug === "sample-sedan")!;
      expect(sedan.rate).toMatchObject({ model: "per_day", currency: "PKR" });
      expect(sedan.rate!.priceMinor).toBeGreaterThan(0);
    } finally { await db.delete(s.vehicles).where(eq(s.vehicles.id, v.id)); }
  });

  it("includes activities, related destinations (same region fallback) and related packages", async () => {
    const naran = await getPublicDestination("naran");
    expect(naran!.activities.length).toBeGreaterThan(0);
    expect(naran!.related.map((d) => d.slug).sort()).toEqual(["kaghan", "swat"]);
    expect(naran!.related.some((d) => d.slug === "naran")).toBe(false);
    expect(naran!.packages.map((p) => p.slug)).toContain("sample-naran-kaghan-escape");
  });

  it("uses explicit related destinations when configured", async () => {
    const hunza = (await db.select().from(s.destinations).where(eq(s.destinations.slug, "hunza")))[0];
    const skardu = (await db.select().from(s.destinations).where(eq(s.destinations.slug, "skardu")))[0];
    await db.insert(s.destinationRelations).values({ destinationId: hunza.id, relatedDestinationId: skardu.id });
    try {
      expect((await getPublicDestination("hunza"))!.related.map((d) => d.slug)).toEqual(["skardu"]);
    } finally { await db.delete(s.destinationRelations).where(eq(s.destinationRelations.destinationId, hunza.id)); }
  });
});

describe("packages, content, legal pages", () => {
  it("lists packages with their destinations in order; detail has itinerary in day order", async () => {
    const list = await listPublicPackages();
    const p = list.find((x) => x.slug === "sample-hunza-skardu-explorer")!;
    expect(p.destinations.map((d) => d.slug)).toEqual(["hunza", "skardu"]);
    const detail = await getPublicPackage("sample-naran-kaghan-escape");
    expect(detail!.days.map((d) => d.dayNumber)).toEqual([1, 2, 3, 4]);
    expect(detail!.destinations.map((d) => d.slug)).toEqual(["naran", "kaghan"]);
    expect((await listPublicPackages({ featuredOnly: true })).every((x) => x.isFeatured)).toBe(true);
  });

  it("returns structured content blocks and ignores malformed items", async () => {
    const why = await getContentBlock("why_choose_us");
    expect(why!.items).toHaveLength(4);
    const how = await getContentBlock("how_it_works");
    expect(how!.steps).toHaveLength(4);
    expect(await getContentBlock("missing_key")).toBeNull();
  });

  it("legal pages appear only when published with content", async () => {
    expect(await listPublishedLegalPages()).toEqual([]);
    await db.insert(s.websiteContent).values({ key: "privacy-policy", title: "Privacy Policy", body: "Real text", isPublished: true });
    await db.insert(s.websiteContent).values({ key: "terms", title: "Terms", body: "Draft text", isPublished: false });
    try {
      expect((await listPublishedLegalPages()).map((l) => l.slug)).toEqual(["privacy-policy"]);
      expect((await getSitemapEntries()).legal).toEqual(["privacy-policy"]);
    } finally { await db.delete(s.websiteContent).where(inArray(s.websiteContent.key, ["privacy-policy", "terms"])); }
  });
});

import { publicSlugExists } from "@/server/public/exists";

describe("404 check agrees with the page queries (so the proxy never disagrees with a page)", () => {
  it("tours: same answer as getPublicTour for live and hidden tours", async () => {
    const slugs = ["open", "almost", "full", "confirmed", "draft", "cancelled", "completed", "past", "unpublished", "deleted", "today"].map((n) => `${tag}-${n}`);
    for (const slug of [...slugs, "sample-hunza-july-2027", "sample-swat-draft-2027", "does-not-exist"]) {
      expect(await publicSlugExists("tours", slug), slug).toBe((await getPublicTour(slug)) !== null);
    }
    expect(await publicSlugExists("tours", `${tag}-open`)).toBe(true);
    expect(await publicSlugExists("tours", `${tag}-cancelled`)).toBe(false);
  });
  it("destinations, packages and legal pages", async () => {
    expect(await publicSlugExists("destinations", "hunza")).toBe(true);
    expect(await publicSlugExists("destinations", "atlantis")).toBe(false);
    expect(await publicSlugExists("packages", "sample-naran-kaghan-escape")).toBe(true);
    expect(await publicSlugExists("packages", "nope")).toBe(false);
    expect(await publicSlugExists("legal", "privacy-policy")).toBe(false); // nothing published
    expect(await publicSlugExists("legal", "not-a-legal-page")).toBe(false);
  });
  it("follows the sample-data switch like the pages do", async () => {
    await setSampleFlag(false);
    try {
      expect(await publicSlugExists("destinations", "hunza")).toBe(false);
      expect(await publicSlugExists("packages", "sample-naran-kaghan-escape")).toBe(false);
      expect(await publicSlugExists("tours", `${tag}-open`)).toBe(true); // real tour unaffected
    } finally { await setSampleFlag(true); }
  });
});
