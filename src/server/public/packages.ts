import { shortCache } from "./_cache";
import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { destinations, packageItineraryDays, tourPackageDestinations, tourPackages } from "@/db/schema";
import { showSampleData } from "./settings";
import { packageAllowed, showInternational } from "./visibility";

export async function listPublicPackages(opts: { limit?: number; featuredOnly?: boolean } = {}) {
  "use cache";
  shortCache();
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const rows = await db
    .select()
    .from(tourPackages)
    .where(and(packageAllowed(intl), eq(tourPackages.isPublished, true), isNull(tourPackages.deletedAt), show ? undefined : eq(tourPackages.isSample, false), opts.featuredOnly ? eq(tourPackages.isFeatured, true) : undefined))
    .orderBy(desc(tourPackages.isFeatured), asc(tourPackages.sortOrder), asc(tourPackages.title))
    .limit(opts.limit ?? 50);
  if (rows.length === 0) return [];
  const links = await db
    .select({ packageId: tourPackageDestinations.packageId, name: destinations.name, slug: destinations.slug, position: tourPackageDestinations.position })
    .from(tourPackageDestinations)
    .innerJoin(destinations, eq(destinations.id, tourPackageDestinations.destinationId))
    .orderBy(asc(tourPackageDestinations.position));
  return rows.map((p) => ({ ...p, destinations: links.filter((l) => l.packageId === p.id) }));
}

export const packageVisible = (slug: string, show: boolean, intl: boolean) =>
  and(packageAllowed(intl), eq(tourPackages.slug, slug), eq(tourPackages.isPublished, true), isNull(tourPackages.deletedAt), show ? undefined : eq(tourPackages.isSample, false));

export async function getPublicPackage(slug: string) {
  "use cache";
  shortCache();
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const [pkg] = await db
    .select()
    .from(tourPackages)
    .where(packageVisible(slug, show, intl))
    .limit(1);
  if (!pkg) return null;
  const [days, dests] = await Promise.all([
    db.select().from(packageItineraryDays).where(eq(packageItineraryDays.packageId, pkg.id)).orderBy(asc(packageItineraryDays.dayNumber)),
    db.select({ id: destinations.id, name: destinations.name, slug: destinations.slug }).from(tourPackageDestinations)
      .innerJoin(destinations, eq(destinations.id, tourPackageDestinations.destinationId))
      .where(eq(tourPackageDestinations.packageId, pkg.id)).orderBy(asc(tourPackageDestinations.position)),
  ]);
  return { pkg, days, destinations: dests };
}
