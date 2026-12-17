import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import { changeBookingStatus } from "@/server/admin/bookings";
import { exportBookingsCsv, getBookingDetail, listBookings, listToursWithBookings, parseBookingFilters } from "@/server/admin/booking-admin";
import { createTour, getTourAdmin, listToursAdmin, updateTour, updateTourInput } from "@/server/admin/tours";
import { createSeatReservation } from "@/server/reservations";

const admin: Actor = { id: null, label: "s4-admin", permissions: ROLE_PERMISSIONS.super_admin };
const tourReader: Actor = { id: null, label: "s4-reader", permissions: ["tours:read"] };
const nobody: Actor = { id: null, label: "s4-nobody", permissions: [] };
const tag = `s4${Date.now()}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let destId = "", cityId = "", tourId = "";
const tourIds: string[] = [];
let n = 0;
const phone = () => `9244${String(Date.now() % 10_000_000).padStart(7, "0")}${String(++n).padStart(2, "0")}`.slice(0, 13);

beforeAll(async () => {
  destId = (await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree")))[0].id;
  cityId = (await db.select().from(s.cities).where(eq(s.cities.slug, "lahore")))[0].id;
});
afterAll(async () => {
  const bookings = await db.select({ id: s.scheduledTourBookings.id, c: s.scheduledTourBookings.customerId }).from(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.scheduledTourId, tourIds));
  if (bookings.length) await db.delete(s.internalNotes).where(inArray(s.internalNotes.entityId, bookings.map((b) => b.id)));
  await db.delete(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.scheduledTourId, tourIds));
  if (bookings.length) await db.delete(s.customers).where(inArray(s.customers.id, [...new Set(bookings.map((b) => b.c))]));
  await db.delete(s.scheduledTours).where(inArray(s.scheduledTours.id, tourIds));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, "s4-%"));
  await pg.end();
});

describe("tour partial updates (bug fix)", () => {
  it("a title-only update no longer resets type, currency, lists or featured", async () => {
    const t = await createTour(admin, {
      slug: `${tag}-keep`, title: "Keep everything", destinationId: destId, departureCityId: cityId, departureDate: day(30), returnDate: day(33),
      pricePerPersonMinor: 1_000_000, totalSeats: 8, tourType: "adventure", isFeatured: true, included: ["Breakfast"], excluded: ["Tips"],
    });
    tourIds.push(t.id);
    expect(t).toMatchObject({ tourType: "adventure", isFeatured: true });
    const after = await updateTour(admin, t.id, { title: "Renamed tour" });
    expect(after).toMatchObject({ title: "Renamed tour", tourType: "adventure", isFeatured: true, included: ["Breakfast"], excluded: ["Tips"], currencyCode: "PKR" });
  });
  it("the update schema carries no defaults, while create still defaults", () => {
    expect(updateTourInput.parse({ title: "Abc def" })).toEqual({ title: "Abc def" });
  });
  it("create defaults still apply", async () => {
    const t = await createTour(admin, { slug: `${tag}-defaults`, title: "Defaults tour", destinationId: destId, departureCityId: cityId, departureDate: day(30), returnDate: day(31), pricePerPersonMinor: 100, totalSeats: 2 });
    tourIds.push(t.id);
    expect(t).toMatchObject({ tourType: "group", currencyCode: "PKR", isFeatured: false, included: [], excluded: [] });
  });
  it("builds a URL name from the title and date when none is given, and keeps it unique", async () => {
    const base = { title: `${tag} Auto Slug`, destinationId: destId, departureCityId: cityId, departureDate: day(50), returnDate: day(52), pricePerPersonMinor: 100, totalSeats: 2 };
    const a = await createTour(admin, base), b = await createTour(admin, base);
    tourIds.push(a.id, b.id);
    expect(a.slug).toBe(`${tag}-auto-slug-${day(50)}`);
    expect(b.slug).toBe(`${a.slug}-2`);
  });
  it("rejects an unknown departure city or package instead of failing in the database", async () => {
    const t = tourIds[0];
    await expect(updateTour(admin, t, { departureCityId: crypto.randomUUID() })).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { departureCityId: expect.any(Array) } });
    await expect(updateTour(admin, t, { packageId: crypto.randomUUID() })).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { packageId: expect.any(Array) } });
  });
});

describe("tour admin reads", () => {
  it("getTourAdmin returns the tour with seats, and null for unknown or malformed ids", async () => {
    const t = (await getTourAdmin(admin, tourIds[0]))!;
    expect(t).toMatchObject({ remainingSeats: 8, consumedSeats: 0, bookingCount: 0, itinerary: [], images: [] });
    expect(await getTourAdmin(admin, "not-a-uuid")).toBeNull();
    expect(await getTourAdmin(admin, crypto.randomUUID())).toBeNull();
  });
  it("needs tours:read; searches titles literally", async () => {
    await expect(getTourAdmin(nobody, tourIds[0])).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await listToursAdmin(tourReader, { q: "Renamed tour" })).map((x) => x.id)).toContain(tourIds[0]);
    expect(await listToursAdmin(tourReader, { q: "%" })).toEqual(expect.not.arrayContaining([expect.objectContaining({ id: tourIds[0] })]));
  });
});

describe("group bookings admin (list, detail, export)", () => {
  let reference = "", bookingId = "";
  beforeAll(async () => {
    const t = await createTour(admin, { slug: `${tag}-book`, title: `${tag} bookable`, destinationId: destId, departureCityId: cityId, departureDate: day(60), returnDate: day(62), pricePerPersonMinor: 2_000_000, totalSeats: 4 });
    tourId = t.id; tourIds.push(t.id);
    await db.update(s.scheduledTours).set({ isPublished: true, status: "booking_open" }).where(eq(s.scheduledTours.id, t.id));
    const r = await createSeatReservation({ tourSlug: t.slug, fullName: "=Formula Person", phone: phone(), adults: 2, children: 0, idempotencyKey: crypto.randomUUID() });
    reference = r.reference;
    bookingId = (await db.select().from(s.scheduledTourBookings).where(eq(s.scheduledTourBookings.reference, reference)))[0].id;
  });

  it("lists and filters by search, status and tour, with status counts", async () => {
    const all = await listBookings(admin, parseBookingFilters({ tourId }));
    expect(all.rows.map((r) => r.reference)).toEqual([reference]);
    expect(all.statusCounts).toEqual({ pending: 1 });
    expect((await listBookings(admin, parseBookingFilters({ q: reference.slice(-6).toLowerCase() }))).total).toBe(1);
    expect((await listBookings(admin, parseBookingFilters({ tourId, status: "confirmed" }))).total).toBe(0);
    expect((await listBookings(admin, parseBookingFilters({ tourId, status: "open" }))).total).toBe(1);
    expect((await listBookings(admin, parseBookingFilters({ q: "%" }))).total).toBe(0);
  });
  it("treats bad filter input as no filter", () => {
    expect(parseBookingFilters({ status: "nonsense", tourId: "x", page: "-4", from: "soon" })).toMatchObject({ status: "all", tourId: null, page: 1, from: null });
  });
  it("lists only tours that have bookings", async () => {
    expect((await listToursWithBookings(admin)).map((t) => t.id)).toContain(tourId);
    expect((await listToursWithBookings(admin)).map((t) => t.id)).not.toContain(tourIds[0]);
  });
  it("shows the detail with seats left, and updates after a confirmation", async () => {
    expect(await getBookingDetail(admin, "nope")).toBeNull();
    expect((await getBookingDetail(admin, bookingId))!).toMatchObject({ seatsTaken: 0, seatsLeft: 4 });
    await changeBookingStatus(admin, bookingId, "confirmed");
    const d = (await getBookingDetail(admin, bookingId))!;
    expect(d).toMatchObject({ seatsTaken: 2, seatsLeft: 2 });
    expect(d.activity.map((a) => a.action)).toContain("booking.confirmed");
  });
  it("exports a spreadsheet-safe CSV and audits the export", async () => {
    const { csv, count } = await exportBookingsCsv(admin, parseBookingFilters({ tourId }));
    expect(count).toBe(1);
    expect(csv).toContain(reference);
    expect(csv).toContain("'=Formula Person");
    const log = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "booking.export"));
    expect(log.length).toBeGreaterThan(0);
  });
  it("needs bookings:read", async () => {
    await expect(listBookings(nobody, parseBookingFilters({}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(exportBookingsCsv(nobody, parseBookingFilters({}))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
