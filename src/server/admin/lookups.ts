import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { cities, countries, currencies, destinations, regions, seasons } from "@/db/schema";

/** Small option lists used by admin forms. Reading them needs no extra permission beyond being signed in to the admin area. */
export const listActiveCurrencies = () => db.select({ code: currencies.code, name: currencies.name }).from(currencies).where(eq(currencies.isActive, true)).orderBy(asc(currencies.code));
export const listDestinationOptions = () => db.select({ id: destinations.id, name: destinations.name }).from(destinations).where(isNull(destinations.deletedAt)).orderBy(asc(destinations.name));
export const listCountryOptions = () => db.select({ id: countries.id, name: countries.name }).from(countries).orderBy(asc(countries.name));
export const listRegionOptions = () => db.select({ id: regions.id, name: regions.name, countryId: regions.countryId }).from(regions).orderBy(asc(regions.name));
export const listCityOptions = (departureOnly = false) =>
  db.select({ id: cities.id, name: cities.name, regionId: cities.regionId }).from(cities).where(departureOnly ? and(eq(cities.isDepartureCity, true)) : undefined).orderBy(asc(cities.name));

/** Season names and dates for rate forms. Open to anyone who can view the catalogue; pricing rules stay behind pricing:read. */
export async function listSeasonOptions() {
  return db.select({ id: seasons.id, name: seasons.name, startDate: seasons.startDate, endDate: seasons.endDate }).from(seasons).orderBy(asc(seasons.startDate));
}
