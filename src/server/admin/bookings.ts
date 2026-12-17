import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customers, internalNotes, scheduledTourBookings, scheduledTours } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { canTransition } from "@/lib/tour-status";
import { writeAudit } from "../audit";
import { getSiteSettings } from "../public/settings";
import { consumedSeats, syncTourStatus } from "../seats";
import { requirePermission, type Actor } from "./actor";
import { bookingScope } from "./scope";

function isSeatTriggerError(err: unknown) {
  const e = err as { message?: string; cause?: { message?: string } };
  return (e?.message ?? "").includes("seat_capacity_exceeded") || (e?.cause?.message ?? "").includes("seat_capacity_exceeded");
}

export type BookingStatus = "pending" | "contacted" | "confirmed" | "cancelled" | "completed";

/**
 * Moves a seat reservation through its status machine.
 *
 * Confirming is the only step that takes seats. It runs in one transaction that first locks the tour row,
 * so two admins confirming at the same moment are serialised and the second sees the first one's seats.
 * A database trigger enforces the same rule as a last line of defence.
 */
export async function changeBookingStatus(actor: Actor, bookingId: string, to: BookingStatus, opts: { note?: string } = {}) {
  requirePermission(actor, "bookings:update");
  const [ref] = await db.select({ tourId: scheduledTourBookings.scheduledTourId }).from(scheduledTourBookings).where(and(eq(scheduledTourBookings.id, bookingId), bookingScope(actor))).limit(1);
  if (!ref) throw new AppError("Booking not found.", "NOT_FOUND");
  const { almostFullThresholdPercent } = await getSiteSettings(); // read before the transaction (see seats.ts)

  try {
    return await db.transaction(async (tx) => {
      // Lock order: tour first, then booking. Everything that touches seats follows the same order.
      const [tour] = await tx.select().from(scheduledTours).where(eq(scheduledTours.id, ref.tourId)).for("update");
      const [booking] = await tx.select().from(scheduledTourBookings).where(and(eq(scheduledTourBookings.id, bookingId), bookingScope(actor))).for("update");
      if (!booking) throw new AppError("Booking not found.", "NOT_FOUND");
      if (booking.status === to) return booking;
      if (!canTransition(booking.status, to)) {
        throw new AppError(`A booking that is "${booking.status}" cannot be changed to "${to}".`, "CONFLICT");
      }
      if (to === "confirmed") {
        if (["cancelled", "completed", "draft"].includes(tour.status)) throw new AppError(`This tour is ${tour.status}; bookings cannot be confirmed.`, "CONFLICT");
        const used = await consumedSeats(tx, tour.id, booking.id);
        const left = tour.totalSeats - used;
        if (booking.seats > left) {
          throw new AppError(`Only ${Math.max(left, 0)} seat(s) left, but this booking needs ${booking.seats}.`, "CONFLICT");
        }
      }
      const now = new Date();
      const [row] = await tx.update(scheduledTourBookings).set({
        status: to,
        ...(to === "confirmed" ? { confirmedAt: now } : {}),
        ...(to === "cancelled" ? { cancelledAt: now } : {}),
      }).where(eq(scheduledTourBookings.id, bookingId)).returning();
      await syncTourStatus(tx, tour.id, almostFullThresholdPercent);
      if (opts.note?.trim()) await tx.insert(internalNotes).values({ entityType: "scheduled_booking", entityId: bookingId, body: opts.note.trim(), authorId: actor.id });
      await writeAudit(tx, actor, {
        action: `booking.${to}`, entityType: "scheduled_booking", entityId: bookingId,
        summary: `${booking.reference}: ${booking.status} -> ${to} (${booking.seats} seat(s))`, changes: { from: booking.status, to, seats: booking.seats },
      });
      return row;
    });
  } catch (err) {
    if (isSeatTriggerError(err)) throw new AppError("Not enough seats left to confirm this booking.", "CONFLICT");
    throw err;
  }
}

export async function listTourBookings(actor: Actor, tourId: string, opts: { status?: BookingStatus } = {}) {
  requirePermission(actor, "bookings:read");
  const rows = await db
    .select({ booking: scheduledTourBookings, customer: customers })
    .from(scheduledTourBookings)
    .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId))
    .where(and(eq(scheduledTourBookings.scheduledTourId, tourId), opts.status ? eq(scheduledTourBookings.status, opts.status) : undefined, bookingScope(actor)))
    .orderBy(desc(scheduledTourBookings.createdAt));
  return rows.map((r) => ({ ...r.booking, customer: r.customer }));
}

export async function getBookingByReference(actor: Actor, reference: string) {
  requirePermission(actor, "bookings:read");
  const [row] = await db
    .select({ booking: scheduledTourBookings, customer: customers, tourTitle: scheduledTours.title })
    .from(scheduledTourBookings)
    .innerJoin(customers, eq(customers.id, scheduledTourBookings.customerId))
    .innerJoin(scheduledTours, eq(scheduledTours.id, scheduledTourBookings.scheduledTourId))
    .where(and(eq(scheduledTourBookings.reference, reference), bookingScope(actor))).limit(1);
  if (!row) return null;
  const notes = await db.select().from(internalNotes).where(and(eq(internalNotes.entityType, "scheduled_booking"), eq(internalNotes.entityId, row.booking.id))).orderBy(asc(internalNotes.createdAt));
  return { ...row.booking, customer: row.customer, tourTitle: row.tourTitle, notes };
}

export async function addBookingNote(actor: Actor, bookingId: string, body: string) {
  requirePermission(actor, "notes:write");
  const text = body.trim();
  if (!text || text.length > 2000) throw new AppError("Write a note of up to 2000 characters.", "VALIDATION", { body: ["Required"] });
  const [b] = await db.select({ id: scheduledTourBookings.id }).from(scheduledTourBookings).where(and(eq(scheduledTourBookings.id, bookingId), bookingScope(actor))).limit(1);
  if (!b) throw new AppError("Booking not found.", "NOT_FOUND");
  const [note] = await db.insert(internalNotes).values({ entityType: "scheduled_booking", entityId: bookingId, body: text, authorId: actor.id }).returning();
  await writeAudit(db, actor, { action: "booking.note", entityType: "scheduled_booking", entityId: bookingId, summary: "Added internal note" });
  return note;
}


