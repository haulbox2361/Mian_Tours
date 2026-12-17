import { eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import { addBookingNote, changeBookingStatus, getBookingByReference, listTourBookings } from "@/server/admin/bookings";
import type { Actor } from "@/server/admin/actor";
import {
  addTourImage, createTour, deleteTour, duplicateTour, listToursAdmin, removeTourImage, reorderTourImages, replaceItinerary,
  setTourFeatured, setTourPublished, setTourStatus, updateTour,
} from "@/server/admin/tours";
import { getPublicTour, listUpcomingTours } from "@/server/public/tours";
import { hitRateLimit } from "@/server/rate-limit";
import { createSeatReservation, generateReference } from "@/server/reservations";
import { getSeatSummary } from "@/server/seats";

afterAll(async () => { await pg.end(); });

const admin: Actor = { id: null, label: "test-admin", permissions: ROLE_PERMISSIONS.super_admin };
const manager: Actor = { id: null, label: "test-manager", permissions: ROLE_PERMISSIONS.manager };
// Booking-staff rights plus office-wide visibility; the assigned-only rule is covered in access-scope.test.ts.
const staff: Actor = { id: null, label: "test-staff", permissions: [...ROLE_PERMISSIONS.booking_staff, "bookings:assign"] };

const tag = `st${Date.now()}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let destId = "", cityId = "", counter = 0;
const tourIds: string[] = [];

const phone = () => `9233${String(Date.now() % 10_000_000).padStart(7, "0")}${String(++counter).padStart(2, "0")}`.slice(0, 13);

async function mkTour(name: string, over: Record<string, unknown> = {}, publish = true) {
  const t = await createTour(admin, {
    slug: `${tag}-${name}`, title: `Test ${name}`, destinationId: destId, departureCityId: cityId,
    departureDate: day(30), returnDate: day(33), pricePerPersonMinor: 5_000_000, totalSeats: 10, ...over,
  });
  tourIds.push(t.id);
  if (publish) await setTourPublished(admin, t.id, true);
  return (await db.select().from(s.scheduledTours).where(eq(s.scheduledTours.id, t.id)))[0];
}

async function reserve(tourSlug: string, seats = 1, over: Record<string, unknown> = {}) {
  return createSeatReservation({
    tourSlug, fullName: "Test Person", phone: phone(), adults: seats, children: 0, idempotencyKey: crypto.randomUUID(), ...over,
  });
}
async function bookingId(reference: string) {
  return (await db.select().from(s.scheduledTourBookings).where(eq(s.scheduledTourBookings.reference, reference)))[0].id;
}
async function confirmRef(reference: string, actor = manager) { return changeBookingStatus(actor, await bookingId(reference), "confirmed"); }

beforeAll(async () => {
  destId = (await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree")))[0].id;
  cityId = (await db.select().from(s.cities).where(eq(s.cities.slug, "lahore")))[0].id;
  await db.update(s.featureFlags).set({ enabled: true }).where(eq(s.featureFlags.key, "show_sample_data"));
});

afterAll(async () => {
  if (tourIds.length) {
    const bookings = await db.select({ id: s.scheduledTourBookings.id, customerId: s.scheduledTourBookings.customerId }).from(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.scheduledTourId, tourIds));
    const ids = bookings.map((b) => b.id);
    if (ids.length) await db.delete(s.internalNotes).where(inArray(s.internalNotes.entityId, ids));
    await db.delete(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.scheduledTourId, tourIds));
    const cust = [...new Set(bookings.map((b) => b.customerId))];
    if (cust.length) await db.delete(s.customers).where(inArray(s.customers.id, cust));
    await db.delete(s.auditLogs).where(inArray(s.auditLogs.entityId, [...tourIds, ...ids]));
    await db.delete(s.scheduledTours).where(inArray(s.scheduledTours.id, tourIds));
  }
  await db.delete(s.rateLimits).where(like(s.rateLimits.key, `${tag}%`));
});

describe("creating and publishing tours (admin service)", () => {
  it("creates an unpublished draft with the duration worked out from the dates", async () => {
    const t = await mkTour("create", { departureDate: day(40), returnDate: day(46) }, false);
    expect(t.status).toBe("draft");
    expect(t.isPublished).toBe(false);
    expect(t.durationDays).toBe(7);
  });
  it("validates dates, seats, price, links and currency", async () => {
    const base = { slug: `${tag}-bad`, title: "Bad tour", destinationId: destId, departureCityId: cityId, departureDate: day(30), returnDate: day(33), pricePerPersonMinor: 100, totalSeats: 5 };
    await expect(createTour(admin, { ...base, returnDate: day(29) })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, departureDate: "2027-02-31" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, totalSeats: 0 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, pricePerPersonMinor: -1 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, pricePerPersonMinor: 10.5 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, destinationId: crypto.randomUUID() })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createTour(admin, { ...base, currencyCode: "USD" })).rejects.toMatchObject({ code: "VALIDATION" }); // not enabled at launch
    await expect(createTour(admin, { ...base, coverImageUrl: "http://insecure.example/a.jpg" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("rejects a duplicate URL name with a friendly conflict", async () => {
    await mkTour("dup", {}, false);
    await expect(mkTour("dup", {}, false)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("enforces permissions on the server: booking staff cannot create or edit tours", async () => {
    await expect(createTour(staff, { slug: `${tag}-x`, title: "xxx", destinationId: destId, departureCityId: cityId, departureDate: day(30), returnDate: day(31), pricePerPersonMinor: 1, totalSeats: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const t = await mkTour("perm", {}, false);
    await expect(updateTour(staff, t.id, { title: "Hacked" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setTourPublished(staff, t.id, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteTour(manager, t.id)).resolves.toBeUndefined(); // managers may delete (no bookings)
  });
  it("publishing opens booking and makes the tour public; unpublishing hides it", async () => {
    const t = await mkTour("pub", {}, false);
    expect((await listUpcomingTours({ limit: 500 })).some((x) => x.slug === t.slug)).toBe(false);
    const p = await setTourPublished(admin, t.id, true);
    expect(p).toMatchObject({ isPublished: true, status: "booking_open" });
    expect((await listUpcomingTours({ limit: 500 })).some((x) => x.slug === t.slug)).toBe(true);
    await setTourPublished(admin, t.id, false);
    expect((await listUpcomingTours({ limit: 500 })).some((x) => x.slug === t.slug)).toBe(false);
    expect(await getPublicTour(t.slug)).toBeNull();
  });
  it("refuses to publish a tour whose departure date has passed", async () => {
    const t = await mkTour("past", {}, false);
    await db.update(s.scheduledTours).set({ departureDate: day(-3), returnDate: day(-1) }).where(eq(s.scheduledTours.id, t.id));
    await expect(setTourPublished(admin, t.id, true)).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("featuring a tour is reflected publicly", async () => {
    const t = await mkTour("feat");
    await setTourFeatured(admin, t.id, true);
    expect((await listUpcomingTours({ limit: 500 })).find((x) => x.slug === t.slug)?.isFeatured).toBe(true);
  });
  it("writes an audit log entry for each admin action", async () => {
    const t = await mkTour("audit");
    await updateTour(admin, t.id, { title: "Audited title" });
    const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, t.id));
    expect(logs.map((l) => l.action).sort()).toEqual(["tour.create", "tour.publish", "tour.update"]);
    expect(logs.every((l) => l.actorLabel === "test-admin")).toBe(true);
    expect(logs.find((l) => l.action === "tour.update")?.changes).toMatchObject({ title: "Audited title" });
  });
});

describe("editing tours", () => {
  it("changing dates recalculates the duration; changing price does not touch existing bookings", async () => {
    const t = await mkTour("edit");
    const r = await reserve(t.slug, 2);
    const u = await updateTour(admin, t.id, { departureDate: day(50), returnDate: day(52), pricePerPersonMinor: 9_000_000 });
    expect(u.durationDays).toBe(3);
    const b = await getBookingByReference(staff, r.reference);
    expect(b!.totalMinor).toBe(10_000_000); // booked at the old price, preserved
    expect((b!.priceSnapshot as { pricePerPersonMinor: number }).pricePerPersonMinor).toBe(5_000_000);
  });
  it("rejects a return date before departure when only one date is edited", async () => {
    const t = await mkTour("edit-dates");
    await expect(updateTour(admin, t.id, { returnDate: day(10) })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("locks the URL name of a published tour and blocks edits to cancelled tours", async () => {
    const t = await mkTour("lock");
    await expect(updateTour(admin, t.id, { slug: `${tag}-renamed` })).rejects.toMatchObject({ code: "CONFLICT" });
    await setTourStatus(admin, t.id, "cancelled");
    await expect(updateTour(admin, t.id, { title: "Nope nope" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("manual status changes follow the allowed paths; Almost Full / Fully Booked cannot be set by hand", async () => {
    const t = await mkTour("status");
    await expect(setTourStatus(admin, t.id, "almost_full" as never)).rejects.toBeDefined();
    expect((await setTourStatus(admin, t.id, "departure_confirmed")).status).toBe("departure_confirmed");
    expect((await setTourStatus(admin, t.id, "completed")).status).toBe("completed");
    await expect(setTourStatus(admin, t.id, "booking_open")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("cancelling a tour removes it from public lists and unpublishes it", async () => {
    const t = await mkTour("cancel");
    await setTourStatus(admin, t.id, "cancelled");
    expect((await listUpcomingTours({ limit: 500 })).some((x) => x.slug === t.slug)).toBe(false);
    expect((await db.select().from(s.scheduledTours).where(eq(s.scheduledTours.id, t.id)))[0].isPublished).toBe(false);
  });
});

describe("customer seat reservations", () => {
  it("creates a pending request with a reference, a server-calculated total and a price snapshot", async () => {
    const t = await mkTour("res");
    const r = await reserve(t.slug, 3, { adults: 2, children: 1, specialRequirements: "Vegetarian meals" });
    expect(r.reference).toMatch(/^MTT-S-\d{4}-[A-HJKMNP-Z2-9]{6}$/);
    expect(r).toMatchObject({ seats: 3, totalMinor: 15_000_000, currencyCode: "PKR", duplicate: false });
    const b = (await getBookingByReference(staff, r.reference))!;
    expect(b).toMatchObject({ status: "pending", adults: 2, children: 1, seats: 3, specialRequirements: "Vegetarian meals" });
    expect(b.priceSnapshot).toMatchObject({ tourTitle: t.title, pricePerPersonMinor: 5_000_000, seats: 3 });
  });
  it("does not let the client choose the price (extra fields are ignored)", async () => {
    const t = await mkTour("res-price");
    const r = await reserve(t.slug, 1, { totalMinor: 1, pricePerPersonMinor: 1 });
    expect(r.totalMinor).toBe(5_000_000);
  });
  it("a pending request does NOT take a seat; only confirmation does", async () => {
    const t = await mkTour("res-hold");
    await reserve(t.slug, 4);
    expect((await getSeatSummary(db, t.id))).toMatchObject({ remainingSeats: 10, consumedSeats: 0 });
  });
  it("is idempotent: retrying with the same key returns the same reference and stores one booking", async () => {
    const t = await mkTour("res-idem");
    const key = crypto.randomUUID(), p = phone();
    const [a, b] = await Promise.all([
      createSeatReservation({ tourSlug: t.slug, fullName: "Idem Potent", phone: p, adults: 1, idempotencyKey: key }),
      createSeatReservation({ tourSlug: t.slug, fullName: "Idem Potent", phone: p, adults: 1, idempotencyKey: key }),
    ]);
    expect(a.reference).toBe(b.reference);
    const rows = await db.select().from(s.scheduledTourBookings).where(eq(s.scheduledTourBookings.idempotencyKey, key));
    expect(rows).toHaveLength(1);
  });
  it("reuses one customer record per phone number and keeps the original name", async () => {
    const t1 = await mkTour("res-cust-a"), t2 = await mkTour("res-cust-b");
    const p = phone();
    await createSeatReservation({ tourSlug: t1.slug, fullName: "First Name", phone: p, adults: 1, idempotencyKey: crypto.randomUUID() });
    await createSeatReservation({ tourSlug: t2.slug, fullName: "Other Name", phone: p, email: "later@example.com", adults: 1, idempotencyKey: crypto.randomUUID() });
    const cust = await db.select().from(s.customers).where(eq(s.customers.phoneNormalized, p));
    expect(cust).toHaveLength(1);
    expect(cust[0]).toMatchObject({ fullName: "First Name", email: "later@example.com" });
  });
  it("matches the same person across phone formats (+92 / 0300 / spaces)", async () => {
    const t1 = await mkTour("res-fmt-a"), t2 = await mkTour("res-fmt-b");
    const base = String(Date.now()).slice(-7);
    await createSeatReservation({ tourSlug: t1.slug, fullName: "Format Person", phone: `+92 300 ${base}`, adults: 1, idempotencyKey: crypto.randomUUID() });
    await createSeatReservation({ tourSlug: t2.slug, fullName: "Format Person", phone: `92300${base}`, adults: 1, idempotencyKey: crypto.randomUUID() });
    expect(await db.select().from(s.customers).where(eq(s.customers.phoneNormalized, `92300${base}`))).toHaveLength(1);
  });
  it("blocks a second open request from the same phone on the same tour, but allows it once the first is closed", async () => {
    const t = await mkTour("res-twice");
    const p = phone();
    const first = await createSeatReservation({ tourSlug: t.slug, fullName: "Twice Person", phone: p, adults: 1, idempotencyKey: crypto.randomUUID() });
    await expect(createSeatReservation({ tourSlug: t.slug, fullName: "Twice Person", phone: p, adults: 2, idempotencyKey: crypto.randomUUID() })).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/already have an open/i) });
    await changeBookingStatus(staff, await bookingId(first.reference), "cancelled");
    await expect(createSeatReservation({ tourSlug: t.slug, fullName: "Twice Person", phone: p, adults: 2, idempotencyKey: crypto.randomUUID() })).resolves.toMatchObject({ seats: 2 });
  });
  it("rejects more travellers than seats remaining, invalid input and bot submissions", async () => {
    const t = await mkTour("res-limit", { totalSeats: 3 });
    await expect(reserve(t.slug, 4)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(reserve(t.slug, 1, { fullName: "x" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(reserve(t.slug, 1, { phone: "123" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(reserve(t.slug, 1, { email: "not-an-email" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(reserve(t.slug, 1, { idempotencyKey: "not-a-uuid" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(reserve(t.slug, 1, { website: "http://spam.example" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createSeatReservation({ tourSlug: t.slug, fullName: "No Adults", phone: phone(), adults: 0, children: 2, idempotencyKey: crypto.randomUUID() })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("refuses reservations for hidden, cancelled, past or fully booked tours", async () => {
    const draft = await mkTour("res-draft", {}, false);
    await expect(reserve(draft.slug)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const cancelled = await mkTour("res-cancelled");
    await setTourStatus(admin, cancelled.id, "cancelled");
    await expect(reserve(cancelled.slug)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const full = await mkTour("res-full", { totalSeats: 2 });
    await confirmRef((await reserve(full.slug, 2)).reference);
    await expect(reserve(full.slug, 1)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/fully booked/i) });
    await expect(reserve("does-not-exist")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("confirming bookings and seat availability", () => {
  it("confirming takes the seats, and the public page shows the new remaining count", async () => {
    const t = await mkTour("conf", { totalSeats: 10 });
    const r = await reserve(t.slug, 3);
    await confirmRef(r.reference);
    expect(await getSeatSummary(db, t.id)).toMatchObject({ consumedSeats: 3, remainingSeats: 7, effectiveStatus: "booking_open" });
    const pub = await getPublicTour(t.slug);
    expect(pub!.tour).toMatchObject({ seatsRemaining: 7, totalSeats: 10, reservable: true });
  });
  it("status becomes Almost Full at 85% and Fully Booked at 100%, then re-opens when a booking is cancelled", async () => {
    const t = await mkTour("conf-status", { totalSeats: 10 });
    const a = await reserve(t.slug, 8), b = await reserve(t.slug, 1), c = await reserve(t.slug, 1);
    await confirmRef(a.reference);
    expect((await getPublicTour(t.slug))!.tour.status).toBe("booking_open"); // 80%
    await confirmRef(b.reference);
    expect((await getPublicTour(t.slug))!.tour.status).toBe("almost_full"); // 90%
    expect((await db.select().from(s.scheduledTours).where(eq(s.scheduledTours.id, t.id)))[0].status).toBe("almost_full"); // persisted too
    await confirmRef(c.reference);
    const full = (await getPublicTour(t.slug))!.tour;
    expect(full).toMatchObject({ status: "fully_booked", seatsRemaining: 0, reservable: false });
    await changeBookingStatus(staff, await bookingId(b.reference), "cancelled");
    expect((await getPublicTour(t.slug))!.tour).toMatchObject({ status: "almost_full", seatsRemaining: 1, reservable: true });
  });
  it("cannot confirm a booking that no longer fits, and says how many seats are left", async () => {
    const t = await mkTour("conf-over", { totalSeats: 5 });
    const a = await reserve(t.slug, 4), b = await reserve(t.slug, 3);
    await confirmRef(a.reference);
    await expect(confirmRef(b.reference)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("Only 1 seat") });
    expect((await getBookingByReference(staff, b.reference))!.status).toBe("pending");
  });
  it("enforces the booking status machine and keeps history", async () => {
    const t = await mkTour("conf-machine");
    const r = await reserve(t.slug, 1);
    const id = await bookingId(r.reference);
    await changeBookingStatus(staff, id, "contacted");
    await changeBookingStatus(staff, id, "confirmed", { note: "Paid deposit by phone" });
    await changeBookingStatus(staff, id, "cancelled");
    await expect(changeBookingStatus(staff, id, "confirmed")).rejects.toMatchObject({ code: "CONFLICT" });
    const b = (await getBookingByReference(staff, r.reference))!;
    expect(b.status).toBe("cancelled");
    expect(b.confirmedAt).not.toBeNull();
    expect(b.cancelledAt).not.toBeNull();
    expect(b.notes.map((n) => n.body)).toEqual(["Paid deposit by phone"]);
    const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));
    expect(logs.map((l) => l.action).sort()).toEqual(["booking.cancelled", "booking.confirmed", "booking.contacted"]);
  });
  it("is a no-op to set the same status twice, and unknown bookings are NOT_FOUND", async () => {
    const t = await mkTour("conf-noop");
    const id = await bookingId((await reserve(t.slug, 1)).reference);
    await changeBookingStatus(staff, id, "contacted");
    await expect(changeBookingStatus(staff, id, "contacted")).resolves.toMatchObject({ status: "contacted" });
    await expect(changeBookingStatus(staff, crypto.randomUUID(), "confirmed")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("only people with bookings permissions can change bookings or read customer details", async () => {
    const t = await mkTour("conf-perm");
    const id = await bookingId((await reserve(t.slug, 1)).reference);
    const nobody: Actor = { id: null, label: "nobody", permissions: ["tours:read"] };
    await expect(changeBookingStatus(nobody, id, "confirmed")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listTourBookings(nobody, t.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addBookingNote(nobody, id, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await listTourBookings(staff, t.id)).toHaveLength(1);
    expect((await listTourBookings(staff, t.id))[0].customer.fullName).toBe("Test Person");
  });
  it("cannot confirm a booking on a cancelled tour", async () => {
    const t = await mkTour("conf-cancelled");
    const r = await reserve(t.slug, 1);
    await setTourStatus(admin, t.id, "cancelled");
    await expect(confirmRef(r.reference)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("capacity cannot be cut below confirmed seats; raising it re-opens a full tour", async () => {
    const t = await mkTour("conf-cap", { totalSeats: 4 });
    await confirmRef((await reserve(t.slug, 4)).reference);
    expect((await getPublicTour(t.slug))!.tour.status).toBe("fully_booked");
    await expect(updateTour(admin, t.id, { totalSeats: 3 })).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("4 seat") });
    await updateTour(admin, t.id, { totalSeats: 8 });
    expect((await getPublicTour(t.slug))!.tour).toMatchObject({ status: "booking_open", seatsRemaining: 4, reservable: true });
  });
});

describe("overselling is impossible", () => {
  it("20 simultaneous confirmations for a 10-seat tour: exactly 10 succeed", async () => {
    const t = await mkTour("race-1", { totalSeats: 10 });
    const refs = [];
    for (let i = 0; i < 20; i++) refs.push((await reserve(t.slug, 1)).reference);
    const ids = await Promise.all(refs.map(bookingId));
    const results = await Promise.allSettled(ids.map((id) => changeBookingStatus(staff, id, "confirmed")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(failures).toHaveLength(10);
    expect(failures.every((f) => f.reason?.code === "CONFLICT")).toBe(true);
    expect((await getSeatSummary(db, t.id))).toMatchObject({ consumedSeats: 10, remainingSeats: 0, effectiveStatus: "fully_booked" });
  });
  it("mixed party sizes racing: confirmed seats never exceed capacity", async () => {
    const t = await mkTour("race-2", { totalSeats: 7 });
    const sizes = [3, 3, 2, 2, 1, 4, 2, 1, 3, 2];
    const ids = [];
    for (const n of sizes) ids.push(await bookingId((await reserve(t.slug, n)).reference));
    await Promise.allSettled(ids.map((id) => changeBookingStatus(staff, id, "confirmed")));
    const used = (await getSeatSummary(db, t.id))!.consumedSeats;
    expect(used).toBeLessThanOrEqual(7);
    expect(used).toBeGreaterThan(0);
  });
  it("the database itself rejects over-capacity confirmations written directly (trigger)", async () => {
    const t = await mkTour("trigger", { totalSeats: 3 });
    const a = await bookingId((await reserve(t.slug, 2)).reference), b = await bookingId((await reserve(t.slug, 2)).reference);
    await db.execute(sql`update scheduled_tour_bookings set status = 'confirmed' where id = ${a}`);
    await expect(db.execute(sql`update scheduled_tour_bookings set status = 'confirmed' where id = ${b}`)).rejects.toMatchObject({ cause: { message: expect.stringContaining("seat_capacity_exceeded") } });
    await expect(db.execute(sql`update scheduled_tours set total_seats = 1 where id = ${t.id}`)).rejects.toMatchObject({ cause: { message: expect.stringContaining("capacity_below_confirmed_seats") } });
  });
  it("seat counts and statuses are consistent for every tour touched by these tests", async () => {
    const rows = await db.select({ id: s.scheduledTours.id, total: s.scheduledTours.totalSeats }).from(s.scheduledTours).where(inArray(s.scheduledTours.id, tourIds));
    for (const r of rows) expect((await getSeatSummary(db, r.id))!.consumedSeats).toBeLessThanOrEqual(r.total);
  });
});

describe("duplicating, deleting, itinerary and photos", () => {
  it("duplicate copies details, itinerary and photos as an unpublished draft with shifted dates, and no bookings", async () => {
    const t = await mkTour("dupe-src", { departureDate: day(30), returnDate: day(33), included: ["Hotel"], title: "Source tour" });
    await replaceItinerary(admin, t.id, [{ dayNumber: 1, title: "Arrive" }, { dayNumber: 2, title: "Explore", description: "Sights" }]);
    await addTourImage(admin, t.id, { url: "https://cdn.example/a.jpg", altText: "A" });
    await reserve(t.slug, 2);
    const copy = await duplicateTour(admin, t.id, { departureDate: day(60) });
    tourIds.push(copy.id);
    expect(copy).toMatchObject({ status: "draft", isPublished: false, isFeatured: false, departureDate: day(60), returnDate: day(63), durationDays: 4, included: ["Hotel"], title: "Source tour" });
    expect(copy.slug).not.toBe(t.slug);
    expect((await db.select().from(s.scheduledTourItineraryDays).where(eq(s.scheduledTourItineraryDays.scheduledTourId, copy.id))).map((d) => d.title).sort()).toEqual(["Arrive", "Explore"]);
    expect(await db.select().from(s.scheduledTourImages).where(eq(s.scheduledTourImages.scheduledTourId, copy.id))).toHaveLength(1);
    expect(await db.select().from(s.scheduledTourBookings).where(eq(s.scheduledTourBookings.scheduledTourId, copy.id))).toHaveLength(0);
    const second = await duplicateTour(admin, t.id, { departureDate: day(60) });
    tourIds.push(second.id);
    expect(second.slug).not.toBe(copy.slug); // unique even when duplicated twice for the same date
  });
  it("refuses to delete a tour that has bookings, but allows deleting an empty one", async () => {
    const withBooking = await mkTour("del-yes");
    await reserve(withBooking.slug, 1);
    await expect(deleteTour(admin, withBooking.id)).rejects.toMatchObject({ code: "CONFLICT" });
    const empty = await mkTour("del-no", {}, false);
    await deleteTour(admin, empty.id);
    await expect(updateTour(admin, empty.id, { title: "Zombie" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("itinerary: replaced as a whole, must be consecutive and fit the tour length", async () => {
    const t = await mkTour("itin", { departureDate: day(30), returnDate: day(32) }); // 3 days
    await replaceItinerary(admin, t.id, [{ dayNumber: 2, title: "Second" }, { dayNumber: 1, title: "First" }]);
    expect((await getPublicTour(t.slug))!.itinerary.map((d) => d.title)).toEqual(["First", "Second"]);
    await expect(replaceItinerary(admin, t.id, [{ dayNumber: 1, title: "a" }, { dayNumber: 3, title: "c" }])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(replaceItinerary(admin, t.id, [{ dayNumber: 1, title: "a" }, { dayNumber: 1, title: "b" }])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(replaceItinerary(admin, t.id, [1, 2, 3, 4].map((n) => ({ dayNumber: n, title: `d${n}` })))).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await getPublicTour(t.slug))!.itinerary).toHaveLength(2); // failed attempts changed nothing
    await replaceItinerary(admin, t.id, []);
    expect((await getPublicTour(t.slug))!.itinerary).toHaveLength(0);
  });
  it("photos: https only, reorderable, removable", async () => {
    const t = await mkTour("imgs");
    await expect(addTourImage(admin, t.id, { url: "javascript:alert(1)" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addTourImage(admin, t.id, { url: "http://plain.example/a.jpg" })).rejects.toMatchObject({ code: "VALIDATION" });
    const a = await addTourImage(admin, t.id, { url: "https://cdn.example/1.jpg" });
    const b = await addTourImage(admin, t.id, { url: "https://cdn.example/2.jpg" });
    await reorderTourImages(admin, t.id, [b.id, a.id]);
    expect((await getPublicTour(t.slug))!.images.map((i) => i.url)).toEqual(["https://cdn.example/2.jpg", "https://cdn.example/1.jpg"]);
    await expect(reorderTourImages(admin, t.id, [a.id])).rejects.toMatchObject({ code: "CONFLICT" });
    await removeTourImage(admin, t.id, a.id);
    expect((await getPublicTour(t.slug))!.images).toHaveLength(1);
    await expect(removeTourImage(admin, t.id, a.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("admin list shows live seat figures and open requests", async () => {
    const t = await mkTour("adminlist", { totalSeats: 6 });
    await confirmRef((await reserve(t.slug, 2)).reference);
    await reserve(t.slug, 1);
    const row = (await listToursAdmin(admin)).find((x) => x.id === t.id)!;
    expect(row).toMatchObject({ consumedSeats: 2, remainingSeats: 4, openRequests: 1 });
    await expect(listToursAdmin(staff)).resolves.toBeDefined(); // booking staff can read tours
    await expect(listToursAdmin({ id: null, label: "x", permissions: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("rate limiting and references", () => {
  it("allows up to the limit in a window, then blocks, per key", async () => {
    const key = `${tag}-ip-a`;
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await hitRateLimit(key, 3, 600)).allowed);
    expect(results).toEqual([true, true, true, false, false]);
    expect((await hitRateLimit(`${tag}-ip-b`, 3, 600)).allowed).toBe(true);
  });
  it("counts correctly under concurrency", async () => {
    const key = `${tag}-ip-c`;
    const res = await Promise.all(Array.from({ length: 8 }, () => hitRateLimit(key, 5, 600)));
    expect(res.filter((r) => r.allowed)).toHaveLength(5);
  });
  it("references are unambiguous and effectively unique", () => {
    const refs = new Set(Array.from({ length: 2000 }, () => generateReference("S")));
    expect(refs.size).toBe(2000);
    for (const r of refs) expect(r).toMatch(/^MTT-S-\d{4}-[A-HJKMNP-Z2-9]{6}$/);
  });
});

describe("public listing filters", () => {
  it("filters by destination, city, price, duration, type and date range", async () => {
    const cheap = await mkTour("flt-cheap", { pricePerPersonMinor: 1_000_000, departureDate: day(100), returnDate: day(101), tourType: "family" });
    const dear = await mkTour("flt-dear", { pricePerPersonMinor: 9_000_000, departureDate: day(200), returnDate: day(209), tourType: "adventure" });
    const slugs = async (o = {}) => (await listUpcomingTours({ limit: 500, ...o })).map((x) => x.slug);
    expect(await slugs({ maxPriceMinor: 2_000_000 })).toContain(cheap.slug);
    expect(await slugs({ maxPriceMinor: 2_000_000 })).not.toContain(dear.slug);
    expect(await slugs({ minDays: 8 })).toContain(dear.slug);
    expect(await slugs({ minDays: 8 })).not.toContain(cheap.slug);
    expect(await slugs({ maxDays: 3 })).toContain(cheap.slug);
    expect(await slugs({ tourType: "adventure" })).toEqual([dear.slug]);
    expect(await slugs({ from: day(150) })).toContain(dear.slug);
    expect(await slugs({ from: day(150) })).not.toContain(cheap.slug);
    expect(await slugs({ to: day(150) })).not.toContain(dear.slug);
    expect(await slugs({ departureCityId: cityId, destinationSlug: "murree", tourType: "family" })).toEqual([cheap.slug]);
    expect(await slugs({ departureCityId: crypto.randomUUID() })).toEqual([]);
  });
  it("homepage list puts featured tours before the others", async () => {
    const { listHomepageTours } = await import("@/server/public/tours");
    const f = await mkTour("home-feat", { departureDate: day(400), returnDate: day(402), isFeatured: true });
    const list = await listHomepageTours(500);
    const firstPlain = list.findIndex((x) => !x.isFeatured);
    expect(list.slice(0, firstPlain).every((x) => x.isFeatured)).toBe(true);
    expect(list.slice(firstPlain).every((x) => !x.isFeatured)).toBe(true);
    expect(list.findIndex((x) => x.slug === f.slug)).toBeLessThan(firstPlain);
  });
});
