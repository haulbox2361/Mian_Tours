import { db } from "@/db/client";
import { destinations, scheduledTours, tourPackages } from "@/db/schema";
import { LEGAL_PAGES, getContentBlock } from "./content";
import { destinationVisible } from "./destinations";
import { packageVisible } from "./packages";
import { showSampleData } from "./settings";
import { tourVisible } from "./tours";
import { showInternational } from "./visibility";

export type SlugKind = "destinations" | "tours" | "packages" | "legal";

/**
 * Cheap "does this public page exist?" check used by the proxy so unknown URLs get a real HTTP 404
 * (a not-found thrown inside a streamed page can only return 200 + noindex).
 * Uses exactly the same visibility conditions as the page queries.
 */
export async function publicSlugExists(kind: SlugKind, slug: string): Promise<boolean> {
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  switch (kind) {
    case "destinations":
      return (await db.select({ id: destinations.id }).from(destinations).where(destinationVisible(slug, show, intl)).limit(1)).length > 0;
    case "tours":
      return (await db.select({ id: scheduledTours.id }).from(scheduledTours).where(tourVisible(slug, show, intl)).limit(1)).length > 0;
    case "packages":
      return (await db.select({ id: tourPackages.id }).from(tourPackages).where(packageVisible(slug, show, intl)).limit(1)).length > 0;
    case "legal":
      return Boolean(LEGAL_PAGES[slug] && (await getContentBlock(slug))?.body);
  }
}
