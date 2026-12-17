import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { countries, destinations } from "@/db/schema";
import { showSampleData } from "./settings";
import { listUpcomingTours } from "./tours";
import { destinationAllowed, showInternational } from "./visibility";

/** Published international destinations by country, and their upcoming departures. Null while switched off. */
export async function getInternationalPage() {
  if (!(await showInternational())) return null;
  const show = await showSampleData();
  const rows = await db.select({ destination: destinations, country: countries.name }).from(destinations)
    .innerJoin(countries, eq(countries.id, destinations.countryId))
    .where(and(destinationAllowed(true), eq(countries.isInternational, true), eq(destinations.isPublished, true), isNull(destinations.deletedAt), show ? undefined : eq(destinations.isSample, false)))
    .orderBy(asc(countries.name), asc(destinations.sortOrder), asc(destinations.name));
  const byCountry = new Map<string, (typeof destinations.$inferSelect)[]>();
  for (const r of rows) byCountry.set(r.country, [...(byCountry.get(r.country) ?? []), r.destination]);
  const ids = new Set(rows.map((r) => r.destination.id));
  const tours = (await listUpcomingTours({ limit: 500 })).filter((t) => ids.has(t.destinationId));
  return { countries: [...byCountry].map(([name, list]) => ({ name, destinations: list })), tours };
}
