import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { canOpen, canWriteAt } from "@/lib/admin-sections";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import { assignWork, listAssignees } from "@/server/admin/assignment";
import { exportBookingsCsv, getBookingDetail, listBookings, listToursWithBookings, parseBookingFilters } from "@/server/admin/booking-admin";
import { addBookingNote, changeBookingStatus, getBookingByReference, listTourBookings } from "@/server/admin/bookings";
import { getCustomerDetail, listCustomers } from "@/server/admin/customers-admin";
import { getDashboard } from "@/server/admin/dashboard";
import { changeInquiryStatus } from "@/server/admin/inquiries";
import { addInquiryNote, exportInquiriesCsv, getInquiryDetail, listInquiries, parseInquiryFilters } from "@/server/admin/inquiry-admin";
import { createQuotation, deleteDraftQuotation, getQuotation, listQuotations, saveQuotation, sendQuotation, setQuotationOutcome } from "@/server/admin/quotations";
import { getCompanySettings, updateCompanySettings } from "@/server/admin/settings-admin";

const TAG = "scope-test";
let manager: Actor, sam: Actor, ali: Actor, gone: string;
let mine: string, theirs: string, tourId: string, myBooking: string, theirBooking: string, myCustomer: string, theirCustomer: string, theirQuote: string;
const boss: Actor = { id: null, label: TAG, permissions: ["*"] };
let settingsBefore: typeof s.companySettings.$inferSelect | undefined;

async function cleanup() {
  const custs = (await db.select({ id: s.customers.id }).from(s.customers).where(like(s.customers.fullName, `${TAG}%`))).map((c) => c.id);
  if (custs.length) {
    const inqs = (await db.select({ id: s.customTourInquiries.id }).from(s.customTourInquiries).where(inArray(s.customTourInquiries.customerId, custs))).map((i) => i.id);
    if (inqs.length) await db.delete(s.quotations).where(inArray(s.quotations.inquiryId, inqs));
    await db.delete(s.customTourInquiries).where(inArray(s.customTourInquiries.customerId, custs));
    await db.delete(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.customerId, custs));
    await db.delete(s.customers).where(inArray(s.customers.id, custs));
  }
  await db.delete(s.scheduledTours).where(like(s.scheduledTours.title, `${TAG}%`));
  await db.delete(s.adminUsers).where(like(s.adminUsers.email, `%@${TAG}.example`));
}

beforeAll(async () => {
  await cleanup();
  [settingsBefore] = await db.select().from(s.companySettings);
  const roles = await db.select().from(s.adminRoles);
  const user = async (name: string, role: "manager" | "booking_staff", isActive = true) => {
    const [u] = await db.insert(s.adminUsers).values({ email: `${name}@${TAG}.example`, fullName: `${TAG} ${name}`, passwordHash: "x", isActive, roleId: roles.find((r) => r.key === role)!.id }).returning();
    return { id: u.id, label: u.fullName, permissions: ROLE_PERMISSIONS[role] } as Actor;
  };
  manager = await user("manager", "manager"); sam = await user("sam", "booking_staff"); ali = await user("ali", "booking_staff");
  gone = (await user("gone", "booking_staff", false)).id!;

  const customer = async (name: string, phone: string) => (await db.insert(s.customers).values({ fullName: `${TAG} ${name}`, phone, phoneNormalized: phone }).returning())[0].id;
  myCustomer = await customer("mine", "923009990001"); theirCustomer = await customer("theirs", "923009990002");
  const inquiry = async (ref: string, customerId: string) => (await db.insert(s.customTourInquiries).values({
    reference: ref, customerId, departureCity: "Lahore", departureDate: "2031-05-01", returnDate: "2031-05-05", adults: 2, currencyCode: "PKR",
  }).returning())[0].id;
  mine = await inquiry("SCOPE-I-1", myCustomer); theirs = await inquiry("SCOPE-I-2", theirCustomer);
  const [destination] = await db.select({ id: s.destinations.id }).from(s.destinations).limit(1);
  const [city] = await db.select({ id: s.cities.id }).from(s.cities).limit(1);
  const [tour] = await db.insert(s.scheduledTours).values({ destinationId: destination.id, departureCityId: city.id, slug: `${TAG}-tour`, title: `${TAG} tour`, departureDate: "2031-06-01", returnDate: "2031-06-05", durationDays: 5, pricePerPersonMinor: 100, currencyCode: "PKR", totalSeats: 10, status: "booking_open" }).returning();
  tourId = tour.id;
  const booking = async (ref: string, customerId: string) => (await db.insert(s.scheduledTourBookings).values({ reference: ref, scheduledTourId: tourId, customerId, seats: 1, adults: 1, priceSnapshot: {}, totalMinor: 100, currencyCode: "PKR" }).returning())[0].id;
  myBooking = await booking("SCOPE-B-1", myCustomer); theirBooking = await booking("SCOPE-B-2", theirCustomer);

  await assignWork(manager, "inquiry", mine, sam.id); await assignWork(manager, "booking", myBooking, sam.id);
  await assignWork(manager, "inquiry", theirs, ali.id); await assignWork(manager, "booking", theirBooking, ali.id);
  theirQuote = (await createQuotation(ali, theirs)).id;
});
afterAll(async () => {
  await cleanup();
  if (settingsBefore) await db.update(s.companySettings).set(settingsBefore).where(eq(s.companySettings.id, 1));
});

const notFound = { code: "NOT_FOUND" };

describe("assigning work", () => {
  it("is for managers, to active staff only", async () => {
    await expect(assignWork(sam, "inquiry", theirs, sam.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listAssignees(sam)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assignWork(manager, "inquiry", mine, gone)).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await listAssignees(manager)).map((u) => u.id)).not.toContain(gone);
  });
});

describe("Booking Staff see only what is assigned to them", () => {
  const inq = () => parseInquiryFilters({ q: TAG }), bok = () => parseBookingFilters({ q: TAG });
  it("in lists, counts and exports", async () => {
    expect((await listInquiries(sam, inq())).rows.map((r) => r.id)).toEqual([mine]);
    expect((await listBookings(sam, bok())).rows.map((r) => r.id)).toEqual([myBooking]);
    expect((await exportInquiriesCsv(sam, inq())).csv).not.toContain("SCOPE-I-2");
    expect((await exportBookingsCsv(sam, bok())).csv).not.toContain("SCOPE-B-2");
    expect((await listTourBookings(sam, tourId)).map((b) => b.id)).toEqual([myBooking]);
    expect((await listQuotations(sam, { q: TAG })).total).toBe(0);
    expect((await listCustomers(sam, { q: TAG })).rows).toEqual([expect.objectContaining({ id: myCustomer, inquiries: 1, bookings: 1 })]);
    const d = await getDashboard(sam);
    expect([d.inquiries!.total, d.bookings!.pending, d.customers!.total, d.quotations!.byStatus.draft ?? 0]).toEqual([1, 1, 1, 0]);
  });
  it("cannot open someone else's records by id or reference", async () => {
    expect(await getInquiryDetail(sam, theirs)).toBeNull();
    expect(await getBookingDetail(sam, theirBooking)).toBeNull();
    expect(await getBookingByReference(sam, "SCOPE-B-2")).toBeNull();
    expect(await getCustomerDetail(sam, theirCustomer)).toBeNull();
    expect(await getQuotation(sam, theirQuote)).toBeNull();
    expect(await getInquiryDetail(sam, mine)).not.toBeNull();
  });
  it("cannot change them either", async () => {
    for (const attempt of [
      () => addInquiryNote(sam, theirs, "x"), () => changeInquiryStatus(sam, theirs, "contacted"), () => createQuotation(sam, theirs),
      () => saveQuotation(sam, theirQuote, { lines: [], notes: null, validUntil: null }), () => deleteDraftQuotation(sam, theirQuote),
      () => sendQuotation(sam, theirQuote), () => setQuotationOutcome(sam, theirQuote, "accepted"),
      () => changeBookingStatus(sam, theirBooking, "contacted"), () => addBookingNote(sam, theirBooking, "x"),
    ]) await expect(attempt()).rejects.toMatchObject(notFound);
    await expect(changeBookingStatus(sam, myBooking, "contacted")).resolves.toMatchObject({ status: "contacted" });
  });
  it("lose access as soon as work is taken away", async () => {
    await assignWork(manager, "booking", myBooking, null);
    expect(await getBookingDetail(sam, myBooking)).toBeNull();
    expect((await listToursWithBookings(sam)).map((t) => t.id)).not.toContain(tourId);
    expect((await listBookings(manager, parseBookingFilters({ q: TAG, assigned: "none" }))).rows.map((r) => r.id)).toEqual([myBooking]);
    expect((await listBookings(manager, bok())).total).toBe(2);
  });
});

describe("screens per role", () => {
  it("opens and edits only what the role allows", () => {
    const staff = ROLE_PERMISSIONS.booking_staff, mgr = ROLE_PERMISSIONS.manager;
    for (const p of ["/admin/users", "/admin/settings", "/admin/pricing", "/admin/audit", "/admin/services/new"]) expect(canOpen(staff, p), p).toBe(false);
    for (const p of ["/admin", "/admin/account", "/admin/inquiries", "/admin/services", "/admin/services/abc"]) expect(canOpen(staff, p), p).toBe(true);
    expect(canWriteAt(staff, "/admin/services/abc")).toBe(false);
    expect(canWriteAt(staff, "/admin/bookings/abc")).toBe(true);
    expect(canOpen(mgr, "/admin/settings")).toBe(true);
    expect(canWriteAt(mgr, "/admin/settings")).toBe(false);
  });
});

describe("company settings", () => {
  const good = { companyName: "Mian Tours & Travels", almostFullThresholdPercent: 85, logoUrl: "https://example.com/logo.png", faviconUrl: "/icon.png", primaryPhone: "+92 300 1234567" };
  it("can be read by a manager and changed only by a Super Admin", async () => {
    await expect(getCompanySettings(sam)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateCompanySettings(manager, good)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await updateCompanySettings(boss, good);
    expect(await getCompanySettings(manager)).toMatchObject({ logoUrl: good.logoUrl, faviconUrl: "/icon.png", secondaryPhone: null });
  });
  it("rejects links that could run script or are not links at all", async () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.test/x.png", "/\\evil.test", "not a link"]) {
      await expect(updateCompanySettings(boss, { ...good, logoUrl: bad }), bad).rejects.toMatchObject({ fieldErrors: { logoUrl: expect.anything() } });
      await expect(updateCompanySettings(boss, { ...good, facebookUrl: bad }), bad).rejects.toMatchObject({ code: "VALIDATION" });
    }
    await expect(updateCompanySettings(boss, { ...good, almostFullThresholdPercent: 101 })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
