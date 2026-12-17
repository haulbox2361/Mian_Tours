import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { cities, customers, destinations, scheduledTourBookings, scheduledTours } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { effectiveTourStatus, isReservable, seatsRemaining } from "@/lib/tour-status";
import { normalizePhone, parseInput, phoneSchema } from "@/lib/validation";
import { groupBookingRows } from "@/lib/request-summary";
import { queueNewRequestEmails } from "./notifications/outbox";
import { consumedSeats } from "./seats";
import { getSiteSettings, showSampleData } from "./public/settings";
import { tourVisible } from "./public/tours";
import { showInternational } from "./public/visibility";

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const reservationInput = z.object({
  tourSlug: z.string().min(1).max(120),
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  phone: phoneSchema,
  whatsappNumber: z.preprocess(emptyToNull, phoneSchema.nullish()),
  email: z.preprocess(emptyToNull, z.string().trim().email("Enter a valid email address").max(200).nullish()),
  adults: z.coerce.number().int("Enter a whole number").min(1, "At least one adult is required").max(20),
  children: z.coerce.number().int("Enter a whole number").min(0).max(20).default(0),
  specialRequirements: z.preprocess(emptyToNull, z.string().trim().max(1000).nullish()),
  idempotencyKey: z.string().uuid(),
  /** Honeypot: real visitors never fill this in. */
  website: z.string().max(0, "Invalid submission").optional().default(""),
});

const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
export function generateReference(prefix = "S", now = new Date()): string {
  const yymm = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const code = Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join(""); // 31^6 ≈ 887 million combinations per month
  return `MTT-${prefix}-${yymm}-${code}`;
}

/** Everything the confirmation screen and its WhatsApp message need, taken from what was stored. */
export type ReservationResult = {
  reference: string; seats: number; totalMinor: number; currencyCode: string; tourTitle: string; duplicate: boolean;
  customerName: string; destinationName: string | null; departureCity: string | null;
  departureDate: string; returnDate: string; adults: number; children: number; pricePerPersonMinor: number; specialRequirements: string | null;
};

/**
 * Creates a PENDING seat request. Seats are not held until an admin confirms (see tour-status.ts), but a request
 * larger than the seats still available is rejected up front, and confirmation re-checks under a lock.
 * Safe to retry: the same idempotency key always returns the same reference.
 */
export async function createSeatReservation(raw: unknown): Promise<ReservationResult> {
  const input = parseInput(reservationInput, raw);
  const phoneNormalized = normalizePhone(input.phone);
  const seats = input.adults + input.children;
  const [show, intl] = await Promise.all([showSampleData(), showInternational()]);
  const { almostFullThresholdPercent } = await getSiteSettings();

  const existing = await findByKey(input.idempotencyKey);
  if (existing) return existing;

  return db.transaction(async (tx) => {
    // A parallel retry may have committed since the check above: recognise it before any duplicate guard runs.
    const already = await findByKey(input.idempotencyKey, tx);
    if (already) return already;

    const [tour] = await tx.select().from(scheduledTours).where(tourVisible(input.tourSlug, show, intl)).limit(1);
    if (!tour) throw new AppError("This tour is no longer available.", "NOT_FOUND");

    const used = await consumedSeats(tx, tour.id);
    const remaining = seatsRemaining(tour.totalSeats, used);
    const status = effectiveTourStatus(tour.status, tour.totalSeats, used, almostFullThresholdPercent);
    if (!isReservable({ effectiveStatus: status, remaining, departureDate: tour.departureDate })) {
      throw new AppError(status === "fully_booked" || remaining === 0 ? "Sorry, this tour is fully booked." : "This tour is not open for reservations.", "CONFLICT");
    }
    if (seats > remaining) {
      throw new AppError(`Only ${remaining} seat${remaining === 1 ? " is" : "s are"} left. Please reduce the number of travellers.`, "CONFLICT", { adults: [`Only ${remaining} seat(s) left`] });
    }

    const [customer] = await tx.insert(customers).values({
      fullName: input.fullName, phone: input.phone, phoneNormalized, whatsappNumber: input.whatsappNumber ?? null, email: input.email ?? null,
    }).onConflictDoUpdate({
      target: customers.phoneNormalized,
      // Keep the original name; refresh optional contact details only when new ones are supplied.
      set: { whatsappNumber: sql`coalesce(excluded.whatsapp_number, ${customers.whatsappNumber})`, email: sql`coalesce(excluded.email, ${customers.email})` },
    }).returning();

    // The customer upsert above waits on a parallel retry's uncommitted row, so look again now that it has committed.
    const retried = await findByKey(input.idempotencyKey, tx);
    if (retried) return retried;

    // One open request per phone number per tour: stops accidental and spam duplicates (retries are handled by the idempotency key).
    const [open] = await tx.select({ id: scheduledTourBookings.id }).from(scheduledTourBookings)
      .where(and(eq(scheduledTourBookings.customerId, customer.id), eq(scheduledTourBookings.scheduledTourId, tour.id), inArray(scheduledTourBookings.status, ["pending", "contacted"]))).limit(1);
    if (open) throw new AppError("We already have an open reservation request for this phone number on this tour. Our team will contact you shortly. To change it, please contact us.", "CONFLICT");

    const totalMinor = tour.pricePerPersonMinor * seats;
    const snapshot = {
      tourId: tour.id, tourSlug: tour.slug, tourTitle: tour.title, departureDate: tour.departureDate, returnDate: tour.returnDate,
      pricePerPersonMinor: tour.pricePerPersonMinor, currencyCode: tour.currencyCode, seats, adults: input.adults, children: input.children, totalMinor,
      contact: { fullName: input.fullName, phone: input.phone, whatsappNumber: input.whatsappNumber ?? null, email: input.email ?? null },
      capturedAt: new Date().toISOString(),
    };

    for (let attempt = 0; attempt < 6; attempt++) {
      const reference = generateReference("S");
      const [row] = await tx.insert(scheduledTourBookings).values({
        reference, scheduledTourId: tour.id, customerId: customer.id, seats, adults: input.adults, children: input.children,
        specialRequirements: input.specialRequirements ?? null, priceSnapshot: snapshot, totalMinor, currencyCode: tour.currencyCode,
        idempotencyKey: input.idempotencyKey,
      }).onConflictDoNothing().returning();
      if (row) {
        const [place] = await tx.select({ destination: destinations.name, city: cities.name }).from(destinations).innerJoin(cities, eq(cities.id, tour.departureCityId)).where(eq(destinations.id, tour.destinationId)).limit(1);
        const result: ReservationResult = {
          reference: row.reference, seats, totalMinor, currencyCode: tour.currencyCode, tourTitle: tour.title, duplicate: false,
          customerName: customer.fullName, destinationName: place?.destination ?? null, departureCity: place?.city ?? null,
          departureDate: tour.departureDate, returnDate: tour.returnDate, adults: input.adults, children: input.children,
          pricePerPersonMinor: tour.pricePerPersonMinor, specialRequirements: input.specialRequirements ?? null,
        };
        // E-mails (when the admin has switched them on) are queued in this same transaction. They never block or fail the request.
        await queueNewRequestEmails(tx, {
          kind: "group_booking", id: row.id, reference: row.reference,
          customer: { fullName: customer.fullName, phone: input.phone, whatsappNumber: input.whatsappNumber ?? null, email: input.email ?? null },
          rows: groupBookingRows({
            reference: row.reference, tourTitle: tour.title, destination: result.destinationName, departureCity: result.departureCity,
            departureDate: tour.departureDate, returnDate: tour.returnDate, adults: input.adults, children: input.children,
            pricePerPerson: { amountMinor: tour.pricePerPersonMinor, currency: tour.currencyCode }, total: { amountMinor: totalMinor, currency: tour.currencyCode },
            specialRequirements: input.specialRequirements ?? null,
          }),
        });
        return result;
      }
      // Either the idempotency key was just used by a parallel request, or the reference collided: check which.
      const again = await findByKey(input.idempotencyKey, tx);
      if (again) return again;
    }
    throw new AppError("Could not create your request. Please try again.", "CONFLICT");
  });
}

async function findByKey(key: string, ex: Pick<typeof db, "select"> = db): Promise<ReservationResult | null> {
  const [row] = await ex
    .select({ b: scheduledTourBookings, t: scheduledTours, customerName: customers.fullName, destination: destinations.name, city: cities.name })
    .from(scheduledTourBookings)
    .innerJoin(scheduledTours, eq(scheduledTours.id, scheduledTourBookings.scheduledTourId))
    .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId))
    .innerJoin(destinations, eq(destinations.id, scheduledTours.destinationId))
    .innerJoin(cities, eq(cities.id, scheduledTours.departureCityId))
    .where(eq(scheduledTourBookings.idempotencyKey, key)).limit(1);
  if (!row) return null;
  const { b, t } = row;
  return {
    reference: b.reference, seats: b.seats, totalMinor: b.totalMinor, currencyCode: b.currencyCode, tourTitle: t.title, duplicate: true,
    customerName: row.customerName, destinationName: row.destination, departureCity: row.city,
    departureDate: t.departureDate, returnDate: t.returnDate, adults: b.adults, children: b.children,
    pricePerPersonMinor: (b.priceSnapshot as { pricePerPersonMinor?: number } | null)?.pricePerPersonMinor ?? t.pricePerPersonMinor,
    specialRequirements: b.specialRequirements,
  };
}
