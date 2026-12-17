import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import { getInternationalEnabled, saveCountry, setInternationalEnabled } from "@/server/admin/international-admin";
import { loadPlannerCatalog } from "@/server/planner/catalog";
import { getPublicDestination, listPublicDestinations } from "@/server/public/destinations";
import { publicSlugExists } from "@/server/public/exists";
import { getInternationalPage } from "@/server/public/international";
import { getPublicPackage, listPublicPackages } from "@/server/public/packages";
import { getSitemapEntries } from "@/server/public/sitemap-data";
import { getPublicTour, listUpcomingTours } from "@/server/public/tours";
import { createSeatReservation } from "@/server/reservations";

const TAG = "intl-test";
const boss: Actor = { id: null, label: TAG, permissions: ["*"] };
let countryId: string, before: boolean;

async function cleanup() {
  await db.delete(s.scheduledTours).where(like(s.scheduledTours.slug, `${TAG}%`));
  await db.delete(s.tourPackages).where(like(s.tourPackages.slug, `${TAG}%`));
  await db.delete(s.destinations).where(like(s.destinations.slug, `${TAG}%`));
  await db.delete(s.countries).where(eq(s.countries.isoCode, "ZZ"));
}
beforeAll(async () => {
  await cleanup();
  before = await getInternationalEnabled(boss);
  countryId = (await saveCountry(boss, null, { name: "Testland", isoCode: "zz", isEnabled: true })).id;
  const [city] = await db.select({ id: s.cities.id }).from(s.cities).limit(1);
  const [pk] = await db.select({ id: s.countries.id }).from(s.countries).where(eq(s.countries.isoCode, "PK"));
  const dest = async (slug: string, c: string) => (await db.insert(s.destinations).values({ slug, name: slug, countryId: c, isPublished: true }).returning())[0].id;
  const abroad = await dest(`${TAG}-abroad`, countryId), home = await dest(`${TAG}-home`, pk.id);
  await db.insert(s.scheduledTours).values({ destinationId: abroad, departureCityId: city.id, slug: `${TAG}-tour`, title: TAG, departureDate: "2031-06-01", returnDate: "2031-06-05", durationDays: 5, pricePerPersonMinor: 100, currencyCode: "PKR", totalSeats: 10, status: "booking_open", isPublished: true });
  // A package with one home and one international stop.
  const [pkg] = await db.insert(s.tourPackages).values({ slug: `${TAG}-package`, title: TAG, durationDays: 5, durationNights: 4, isPublished: true }).returning();
  await db.insert(s.tourPackageDestinations).values([{ packageId: pkg.id, destinationId: home, position: 1 }, { packageId: pkg.id, destinationId: abroad, position: 2 }]);
});
afterAll(async () => { await setInternationalEnabled(boss, before); await cleanup(); });

async function visible() {
  const sitemap = await getSitemapEntries();
  return {
    destination: (await getPublicDestination(`${TAG}-abroad`)) !== null,
    destinationList: (await listPublicDestinations()).some((d) => d.slug === `${TAG}-abroad`),
    tour: (await getPublicTour(`${TAG}-tour`)) !== null,
    tourList: (await listUpcomingTours({ limit: 500 })).some((t) => t.slug === `${TAG}-tour`),
    package: (await getPublicPackage(`${TAG}-package`)) !== null,
    packageList: (await listPublicPackages()).some((p) => p.slug === `${TAG}-package`),
    exists: await publicSlugExists("destinations", `${TAG}-abroad`),
    planner: (await loadPlannerCatalog()).destinations.some((d) => d.slug === `${TAG}-abroad`),
    sitemap: sitemap.destinations.some((d) => d.slug === `${TAG}-abroad`),
  };
}
const all = (value: boolean) => Object.fromEntries(["destination", "destinationList", "tour", "tourList", "package", "packageList", "exists", "planner", "sitemap"].map((k) => [k, value]));
const reserve = () => createSeatReservation({ tourSlug: `${TAG}-tour`, fullName: "Intl Visitor", phone: "03001234999", adults: 1, idempotencyKey: crypto.randomUUID() });

describe("international switch", () => {
  it("hides everything international while off, including from bookings", async () => {
    await setInternationalEnabled(boss, false);
    expect(await visible()).toEqual(all(false));
    expect(await getInternationalPage()).toBeNull();
    await expect(reserve()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await getPublicDestination(`${TAG}-home`)).not.toBeNull();
  });
  it("shows it when on", async () => {
    await setInternationalEnabled(boss, true);
    expect(await visible()).toEqual(all(true));
    const page = await getInternationalPage();
    expect(page!.countries.find((c) => c.name === "Testland")!.destinations.map((d) => d.slug)).toEqual([`${TAG}-abroad`]);
    expect(page!.tours.map((t) => t.slug)).toContain(`${TAG}-tour`);
  });
  it("still hides a disabled country while on", async () => {
    await saveCountry(boss, countryId, { name: "Testland", isoCode: "ZZ", isEnabled: false });
    expect(await visible()).toEqual(all(false));
  });
  it("is controlled by a Super Admin only, and Pakistan cannot be switched off", async () => {
    const manager: Actor = { id: null, label: "m", permissions: ROLE_PERMISSIONS.manager };
    await expect(setInternationalEnabled(manager, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveCountry(manager, null, { name: "X Land", isoCode: "XL", isEnabled: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const [pk] = await db.select().from(s.countries).where(eq(s.countries.isoCode, "PK"));
    await expect(saveCountry(boss, pk.id, { name: "Pakistan", isoCode: "PK", isEnabled: false })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(saveCountry(boss, null, { name: "Again", isoCode: "ZZ", isEnabled: true })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
