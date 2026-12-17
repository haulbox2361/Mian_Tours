import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { scheduledTourBookings, scheduledTours } from "@/db/schema";
import { SEAT_CONSUMING_STATUSES, effectiveTourStatus, seatsRemaining } from "@/lib/tour-status";
import type { Executor } from "./audit";
import { getSiteSettings } from "./public/settings";

/** Seats held by confirmed (and completed) bookings. The only source of truth for availability. */
export async function consumedSeats(ex: Executor, tourId: string, excludeBookingId?: string): Promise<number> {
  const [row] = await ex
    .select({ n: sql<number>`coalesce(sum(${scheduledTourBookings.seats}), 0)`.mapWith(Number) })
    .from(scheduledTourBookings)
    .where(and(
      eq(scheduledTourBookings.scheduledTourId, tourId),
      inArray(scheduledTourBookings.status, [...SEAT_CONSUMING_STATUSES]),
      excludeBookingId ? sql`${scheduledTourBookings.id} <> ${excludeBookingId}` : undefined,
    ));
  return row.n;
}

export async function getSeatSummary(ex: Executor, tourId: string) {
  const [tour] = await ex.select({ totalSeats: scheduledTours.totalSeats, status: scheduledTours.status }).from(scheduledTours).where(eq(scheduledTours.id, tourId)).limit(1);
  if (!tour) return null;
  const consumed = await consumedSeats(ex, tourId);
  const { almostFullThresholdPercent } = await getSiteSettings();
  return {
    totalSeats: tour.totalSeats, consumedSeats: consumed, remainingSeats: seatsRemaining(tour.totalSeats, consumed),
    effectiveStatus: effectiveTourStatus(tour.status, tour.totalSeats, consumed, almostFullThresholdPercent),
  };
}

/**
 * Persist the seat-derived status (booking_open / almost_full / fully_booked). Manual statuses are left alone.
 * `thresholdPercent` is passed in (read it BEFORE opening the transaction): reading settings through the global
 * connection pool from inside a transaction can exhaust the pool and deadlock under concurrent load.
 */
export async function syncTourStatus(ex: Executor, tourId: string, thresholdPercent: number): Promise<void> {
  const [tour] = await ex.select({ status: scheduledTours.status, totalSeats: scheduledTours.totalSeats }).from(scheduledTours).where(eq(scheduledTours.id, tourId)).limit(1);
  if (!tour) return;
  const consumed = await consumedSeats(ex, tourId);
  const next = effectiveTourStatus(tour.status, tour.totalSeats, consumed, thresholdPercent);
  if (next !== tour.status) await ex.update(scheduledTours).set({ status: next }).where(eq(scheduledTours.id, tourId));
}
