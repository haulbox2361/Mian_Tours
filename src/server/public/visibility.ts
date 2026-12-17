/**
 * The one definition of what "international" hides. A destination is visible only when its country is enabled and,
 * for a country outside Pakistan, a Super Admin has switched international travel on. Applied inside the queries,
 * so hidden content never reaches a page, the sitemap, the planner or a booking form.
 */
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { db } from "@/db/client";
import { cities, countries, destinations, regions, tourPackageDestinations, tourPackages, scheduledTours } from "@/db/schema";
import { getFlags } from "./settings";

export const showInternational = async (): Promise<boolean> => (await getFlags()).international_enabled ?? false;

const openCountries = (intl: boolean) =>
  db.select({ id: countries.id }).from(countries).where(and(eq(countries.isEnabled, true), intl ? undefined : eq(countries.isInternational, false)));

export const destinationAllowed = (intl: boolean) => inArray(destinations.countryId, openCountries(intl));

const hiddenDestinations = (intl: boolean) =>
  db.select({ id: destinations.id }).from(destinations)
    .where(notInArray(destinations.countryId, openCountries(intl)));

export const tourAllowed = (intl: boolean) => notInArray(scheduledTours.destinationId, hiddenDestinations(intl));

/** A package that touches even one hidden destination is hidden as a whole. */
export const packageAllowed = (intl: boolean) =>
  notInArray(tourPackages.id, db.select({ id: tourPackageDestinations.packageId }).from(tourPackageDestinations)
    .where(inArray(tourPackageDestinations.destinationId, hiddenDestinations(intl))));

/** Departure cities follow their country in the same way. */
export const cityAllowed = (intl: boolean) =>
  inArray(cities.regionId, db.select({ id: regions.id }).from(regions).where(inArray(regions.countryId, openCountries(intl))));
