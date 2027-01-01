import { shortCache } from "./_cache";
import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  activities, destinationImages, destinationRelations, destinations, hotels, roomRates, roomTypes,
  tourPackageDestinations, tourPackages, vehicleRates, vehicles,
} from "@/db/schema";
import { getSiteSettings, showSampleData } from "./settings";
import { destinationAllowed, packageAllowed, showInternational } from "./visibility";

const RATE_PRIORITY = ["per_day", "per_trip", "per_km", "custom_quote"];

/** Single definition of "this destination page is publicly visible". Used by the page query AND the 404 check. */
export const destinationVisible = (slug: string, show: boolean, intl: boolean) =>
  and(destinationAllowed(intl), eq(destinations.slug, slug), isNull(destinations.deletedAt), eq(destinations.isPublished, true), show ? undefined : eq(destinations.isSample, false));

export async function listPublicDestinations(opts: { limit?: number; featuredFirst?: boolean } = {}) {
  "use cache";
  shortCache();
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const rows = await db
    .select()
    .from(destinations)
    .where(and(destinationAllowed(intl), isNull(destinations.deletedAt), eq(destinations.isPublished, true), show ? undefined : eq(destinations.isSample, false)))
    .orderBy(...(opts.featuredFirst ? [desc(destinations.isFeatured)] : []), asc(destinations.sortOrder), asc(destinations.name))
    .limit(opts.limit ?? 100);
  return rows;
}

export async function getPublicDestination(slug: string) {
  "use cache";
  shortCache();
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const settings = await getSiteSettings();
  const [dest] = await db
    .select()
    .from(destinations)
    .where(destinationVisible(slug, show, intl))
    .limit(1);
  if (!dest) return null;

  const [images, acts, hotelRows, vehicleRows, relatedIds, packageRows] = await Promise.all([
    db.select().from(destinationImages).where(eq(destinationImages.destinationId, dest.id)).orderBy(asc(destinationImages.sortOrder)),
    db.select().from(activities).where(and(eq(activities.destinationId, dest.id), eq(activities.isActive, true), show ? undefined : eq(activities.isSample, false))).orderBy(asc(activities.sortOrder), asc(activities.name)),
    db.select().from(hotels).where(and(eq(hotels.destinationId, dest.id), eq(hotels.isActive, true), isNull(hotels.deletedAt), show ? undefined : eq(hotels.isSample, false))).orderBy(asc(hotels.sortOrder), asc(hotels.name)),
    db.select().from(vehicles).where(and(eq(vehicles.isActive, true), eq(vehicles.isAvailable, true), isNull(vehicles.deletedAt), show ? undefined : eq(vehicles.isSample, false))).orderBy(asc(vehicles.sortOrder), asc(vehicles.name)),
    db.select({ id: destinationRelations.relatedDestinationId }).from(destinationRelations).where(eq(destinationRelations.destinationId, dest.id)).orderBy(asc(destinationRelations.sortOrder)),
    db.select({ pkg: tourPackages }).from(tourPackageDestinations)
      .innerJoin(tourPackages, eq(tourPackages.id, tourPackageDestinations.packageId))
      .where(and(packageAllowed(intl), eq(tourPackageDestinations.destinationId, dest.id), eq(tourPackages.isPublished, true), isNull(tourPackages.deletedAt), show ? undefined : eq(tourPackages.isSample, false)))
      .orderBy(desc(tourPackages.isFeatured), asc(tourPackages.sortOrder)),
  ]);

  // Lowest base nightly rate per hotel, in the default currency only (currencies are never mixed).
  const hotelIds = hotelRows.map((h) => h.id);
  const fromRates = hotelIds.length === 0 ? [] : await db
    .select({ hotelId: roomTypes.hotelId, minPrice: sql<number>`min(${roomRates.priceMinor})`.mapWith(Number) })
    .from(roomRates)
    .innerJoin(roomTypes, eq(roomTypes.id, roomRates.roomTypeId))
    .where(and(inArray(roomTypes.hotelId, hotelIds), eq(roomTypes.isAvailable, true), isNull(roomTypes.deletedAt), isNull(roomRates.seasonId), eq(roomRates.currencyCode, settings.defaultCurrency)))
    .groupBy(roomTypes.hotelId);
  const fromByHotel = new Map(fromRates.map((r) => [r.hotelId, r.minPrice]));

  const vehicleIds = vehicleRows.map((v) => v.id);
  const baseRates = vehicleIds.length === 0 ? [] : await db
    .select()
    .from(vehicleRates)
    .where(and(inArray(vehicleRates.vehicleId, vehicleIds), isNull(vehicleRates.seasonId), isNull(vehicleRates.destinationId), eq(vehicleRates.currencyCode, settings.defaultCurrency)));
  const rateByVehicle = new Map<string, (typeof baseRates)[number]>();
  for (const r of baseRates.sort((a, b) => RATE_PRIORITY.indexOf(a.pricingModel) - RATE_PRIORITY.indexOf(b.pricingModel))) {
    if (!rateByVehicle.has(r.vehicleId)) rateByVehicle.set(r.vehicleId, r);
  }

  // Related destinations: explicit relations first, otherwise other published destinations in the same region.
  let related: (typeof dest)[] = [];
  if (relatedIds.length > 0) {
    const rows = await db.select().from(destinations).where(and(destinationAllowed(intl), inArray(destinations.id, relatedIds.map((r) => r.id)), isNull(destinations.deletedAt), eq(destinations.isPublished, true), show ? undefined : eq(destinations.isSample, false)));
    related = relatedIds.map((r) => rows.find((x) => x.id === r.id)).filter((x): x is typeof dest => Boolean(x));
  } else if (dest.regionId) {
    related = await db.select().from(destinations).where(and(destinationAllowed(intl), eq(destinations.regionId, dest.regionId), ne(destinations.id, dest.id), isNull(destinations.deletedAt), eq(destinations.isPublished, true), show ? undefined : eq(destinations.isSample, false))).orderBy(asc(destinations.sortOrder)).limit(3);
  }

  return {
    destination: dest,
    images,
    activities: acts,
    hotels: hotelRows.map((h) => ({ ...h, fromPriceMinor: fromByHotel.get(h.id) ?? null, currency: settings.defaultCurrency })),
    vehicles: vehicleRows.map((v) => {
      const r = rateByVehicle.get(v.id);
      return { ...v, rate: r ? { model: r.pricingModel, priceMinor: r.priceMinor, currency: r.currencyCode } : null };
    }),
    related,
    packages: packageRows.map((p) => p.pkg),
  };
}
