import { shortCache } from "./_cache";
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { cities, destinations, scheduledTourImages, scheduledTourItineraryDays, scheduledTours } from "@/db/schema";
import { effectiveTourStatus, isReservable, seatsRemaining, todayInPakistan } from "@/lib/tour-status";
import { getSiteSettings, showSampleData } from "./settings";
import { showInternational, tourAllowed } from "./visibility";

/** Statuses that may appear in public "upcoming" lists. Draft, cancelled and completed never do. */
export const UPCOMING_STATUSES = ["booking_open", "almost_full", "fully_booked", "departure_confirmed"] as const;

/** Today's date in Pakistan time, so a tour departing "today" is not dropped early by a UTC server clock. */
const todayPk = sql`(now() at time zone 'Asia/Karachi')::date`;

const consumedSeatsSql = sql<number>`coalesce((select sum(b.seats) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id and b.status in ('confirmed','completed')),0)`.mapWith(Number);

const tourColumns = {
  id: scheduledTours.id, slug: scheduledTours.slug, title: scheduledTours.title, summary: scheduledTours.summary,
  destinationId: scheduledTours.destinationId, destinationName: destinations.name, destinationSlug: destinations.slug,
  departureCityId: scheduledTours.departureCityId, departureCity: cities.name, departureDate: scheduledTours.departureDate, returnDate: scheduledTours.returnDate,
  durationDays: scheduledTours.durationDays, tourType: scheduledTours.tourType,
  pricePerPersonMinor: scheduledTours.pricePerPersonMinor, currencyCode: scheduledTours.currencyCode,
  storedStatus: scheduledTours.status, coverImageUrl: scheduledTours.coverImageUrl, isFeatured: scheduledTours.isFeatured,
  transportationSummary: scheduledTours.transportationSummary, accommodationSummary: scheduledTours.accommodationSummary,
  totalSeats: scheduledTours.totalSeats, consumedSeats: consumedSeatsSql,
};

type RawTour = { storedStatus: string; totalSeats: number; consumedSeats: number; departureDate: string };

/** Adds the seat figures customers see. `status` is the live, seat-derived status. */
function withSeats<T extends RawTour>(row: T, thresholdPercent: number) {
  const remaining = seatsRemaining(row.totalSeats, row.consumedSeats);
  const status = effectiveTourStatus(row.storedStatus, row.totalSeats, row.consumedSeats, thresholdPercent);
  return { ...row, status, seatsRemaining: remaining, reservable: isReservable({ effectiveStatus: status, remaining, departureDate: row.departureDate }) };
}

export type TourFilters = {
  destinationId?: string; destinationSlug?: string; departureCityId?: string;
  from?: string; to?: string; maxPriceMinor?: number; minDays?: number; maxDays?: number; tourType?: string;
  packageId?: string; limit?: number;
};

export async function listUpcomingTours(opts: TourFilters = {}) {
  "use cache";
  shortCache();
  const [show, settings, intl] = await Promise.all([showSampleData(), getSiteSettings(), showInternational()]);
  const rows = await db
    .select(tourColumns)
    .from(scheduledTours)
    .innerJoin(destinations, eq(destinations.id, scheduledTours.destinationId))
    .innerJoin(cities, eq(cities.id, scheduledTours.departureCityId))
    .where(and(
      tourAllowed(intl),
      eq(scheduledTours.isPublished, true),
      isNull(scheduledTours.deletedAt),
      inArray(scheduledTours.status, [...UPCOMING_STATUSES]),
      gte(scheduledTours.departureDate, todayPk as unknown as string),
      show ? undefined : eq(scheduledTours.isSample, false),
      opts.destinationId ? eq(scheduledTours.destinationId, opts.destinationId) : undefined,
      opts.destinationSlug ? eq(destinations.slug, opts.destinationSlug) : undefined,
      opts.departureCityId ? eq(scheduledTours.departureCityId, opts.departureCityId) : undefined,
      opts.packageId ? eq(scheduledTours.packageId, opts.packageId) : undefined,
      opts.from ? gte(scheduledTours.departureDate, opts.from) : undefined,
      opts.to ? lte(scheduledTours.departureDate, opts.to) : undefined,
      // A price limit is in the home currency, so it never compares across currencies.
      opts.maxPriceMinor != null ? and(eq(scheduledTours.currencyCode, settings.defaultCurrency), lte(scheduledTours.pricePerPersonMinor, opts.maxPriceMinor)) : undefined,
      opts.minDays != null ? gte(scheduledTours.durationDays, opts.minDays) : undefined,
      opts.maxDays != null ? lte(scheduledTours.durationDays, opts.maxDays) : undefined,
      opts.tourType ? eq(scheduledTours.tourType, opts.tourType) : undefined,
    ))
    .orderBy(asc(scheduledTours.departureDate), desc(scheduledTours.isFeatured), asc(scheduledTours.title))
    .limit(opts.limit ?? 60);
  return rows.map((r) => withSeats(r, settings.almostFullThresholdPercent));
}

/** Homepage "featured" departures: featured first, then soonest. */
export async function listHomepageTours(limit = 3) {
  "use cache";
  shortCache();
  const all = await listUpcomingTours({ limit: 100 });
  const featured = all.filter((t) => t.isFeatured);
  const rest = all.filter((t) => !t.isFeatured);
  return [...featured, ...rest].slice(0, limit);
}

/** Values that exist on currently listed tours, so filter menus never offer options that return nothing. */
export async function getTourFilterOptions() {
  "use cache";
  shortCache();
  const [tours, { defaultCurrency }] = await Promise.all([listUpcomingTours({ limit: 500 }), getSiteSettings()]);
  const dest = new Map<string, string>(), city = new Map<string, string>(), types = new Set<string>();
  for (const t of tours) { dest.set(t.destinationSlug, t.destinationName); city.set(t.departureCityId, t.departureCity); types.add(t.tourType); }
  const prices = tours.filter((t) => t.currencyCode === defaultCurrency).map((t) => t.pricePerPersonMinor);
  return {
    destinations: [...dest].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name)),
    cities: [...city].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    tourTypes: [...types].sort(),
    maxDurationDays: Math.max(0, ...tours.map((t) => t.durationDays)),
    minPriceMinor: prices.length ? Math.min(...prices) : null,
    maxPriceMinor: prices.length ? Math.max(...prices) : null,
    total: tours.length,
  };
}

export const tourVisible = (slug: string, show: boolean, intl: boolean) =>
  and(
    tourAllowed(intl),
    eq(scheduledTours.slug, slug),
    eq(scheduledTours.isPublished, true),
    isNull(scheduledTours.deletedAt),
    inArray(scheduledTours.status, [...UPCOMING_STATUSES]),
    show ? undefined : eq(scheduledTours.isSample, false),
  );

export async function getPublicTour(slug: string) {
  "use cache";
  shortCache();
  const [show, settings, intl] = await Promise.all([showSampleData(), getSiteSettings(), showInternational()]);
  const [row] = await db
    .select({ ...tourColumns,
      description: scheduledTours.description, meetingPoint: scheduledTours.meetingPoint,
      included: scheduledTours.included, excluded: scheduledTours.excluded, bookingTerms: scheduledTours.bookingTerms,
      cancellationPolicy: scheduledTours.cancellationPolicy, seoTitle: scheduledTours.seoTitle, seoDescription: scheduledTours.seoDescription,
      packageId: scheduledTours.packageId,
    })
    .from(scheduledTours)
    .innerJoin(destinations, eq(destinations.id, scheduledTours.destinationId))
    .innerJoin(cities, eq(cities.id, scheduledTours.departureCityId))
    .where(tourVisible(slug, show, intl))
    .limit(1);
  if (!row) return null;
  const tour = withSeats(row, settings.almostFullThresholdPercent);
  const [itinerary, images] = await Promise.all([
    db.select().from(scheduledTourItineraryDays).where(eq(scheduledTourItineraryDays.scheduledTourId, tour.id)).orderBy(asc(scheduledTourItineraryDays.dayNumber)),
    db.select().from(scheduledTourImages).where(eq(scheduledTourImages.scheduledTourId, tour.id)).orderBy(asc(scheduledTourImages.sortOrder)),
  ]);
  return { tour, itinerary, images };
}

export { todayInPakistan };
