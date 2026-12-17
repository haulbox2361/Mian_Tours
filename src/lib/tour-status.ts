/**
 * Seat and status rules for scheduled group tours. Pure functions, no database access.
 *
 * - Seats are DERIVED: remaining = total - seats of confirmed (and completed) bookings. Nothing stores "remaining".
 * - Pending requests never hold seats (agreed in the architecture): a seat is secured when an admin confirms.
 * - booking_open / almost_full / fully_booked are derived from seat counts. draft, departure_confirmed,
 *   cancelled and completed are set by admins and are never overridden.
 */
export const SEAT_CONSUMING_STATUSES = ["confirmed", "completed"] as const;

export const TOUR_STATUSES = ["draft", "booking_open", "almost_full", "fully_booked", "departure_confirmed", "cancelled", "completed"] as const;
export type TourStatus = (typeof TOUR_STATUSES)[number];

const SEAT_DERIVED: readonly string[] = ["booking_open", "almost_full", "fully_booked"];

export function seatsRemaining(totalSeats: number, consumedSeats: number): number {
  return Math.max(0, totalSeats - consumedSeats);
}

export function effectiveTourStatus(stored: string, totalSeats: number, consumedSeats: number, almostFullPercent = 85): TourStatus {
  if (!SEAT_DERIVED.includes(stored)) return stored as TourStatus;
  const remaining = seatsRemaining(totalSeats, consumedSeats);
  if (remaining === 0) return "fully_booked";
  if (consumedSeats * 100 >= totalSeats * almostFullPercent) return "almost_full";
  return "booking_open";
}

/** Today's date in Pakistan (UTC+5, no daylight saving) as YYYY-MM-DD. */
export function todayInPakistan(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}

export type ReservabilityInput = { effectiveStatus: string; remaining: number; departureDate: string; today?: string };

/** Can a customer currently submit a reservation request for this tour? */
export function isReservable({ effectiveStatus, remaining, departureDate, today = todayInPakistan() }: ReservabilityInput): boolean {
  return ["booking_open", "almost_full", "departure_confirmed"].includes(effectiveStatus) && remaining > 0 && departureDate >= today;
}

export function inclusiveDays(departureDate: string, returnDate: string): number {
  const ms = Date.parse(`${returnDate}T00:00:00Z`) - Date.parse(`${departureDate}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Booking status machine. Cancelled and completed are final so history is never rewritten. */
export const BOOKING_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["contacted", "confirmed", "cancelled"],
  contacted: ["pending", "confirmed", "cancelled"],
  confirmed: ["cancelled", "completed"],
  cancelled: [],
  completed: [],
};

export function canTransition(from: string, to: string): boolean {
  return BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}

export const TOUR_TYPES = ["group", "family", "adventure", "honeymoon", "corporate", "religious", "other"] as const;
export type TourType = (typeof TOUR_TYPES)[number];
