import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { destinations, tourPackages } from "@/db/schema";
import { LEGAL_PAGES, getContentBlock } from "./content";
import { showSampleData } from "./settings";
import { listUpcomingTours } from "./tours";
import { destinationAllowed, packageAllowed, showInternational } from "./visibility";

export async function getSitemapEntries() {
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const [dests, pkgs, tours] = await Promise.all([
    db.select({ slug: destinations.slug, updatedAt: destinations.updatedAt }).from(destinations).where(and(destinationAllowed(intl), eq(destinations.isPublished, true), isNull(destinations.deletedAt), show ? undefined : eq(destinations.isSample, false))),
    db.select({ slug: tourPackages.slug, updatedAt: tourPackages.updatedAt }).from(tourPackages).where(and(packageAllowed(intl), eq(tourPackages.isPublished, true), isNull(tourPackages.deletedAt), show ? undefined : eq(tourPackages.isSample, false))),
    listUpcomingTours({ limit: 500 }),
  ]);
  const legal: string[] = [];
  for (const slug of Object.keys(LEGAL_PAGES)) if ((await getContentBlock(slug))?.body) legal.push(slug);
  return { international: intl, destinations: dests, packages: pkgs, tours: tours.map((t) => ({ slug: t.slug })), legal };
}
