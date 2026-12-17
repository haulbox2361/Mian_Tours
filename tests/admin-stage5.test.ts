import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import * as pkg from "@/server/admin/packages-admin";
import * as cus from "@/server/admin/customers-admin";
import { listAuditLogs, parseAuditFilters } from "@/server/admin/audit-admin";
import { getDashboard } from "@/server/admin/dashboard";
import { createDestinationAdmin } from "@/server/admin/destinations-admin";
import { barPercent } from "@/components/admin/bar-chart";

const tag = `s5${Date.now()}`;
const admin: Actor = { id: null, label: `${tag} admin`, permissions: ["*"] };
const manager: Actor = { id: null, label: `${tag} manager`, permissions: ROLE_PERMISSIONS.manager };
// Booking-staff rights plus office-wide visibility; the assigned-only rule is covered in access-scope.test.ts.
const staff: Actor = { id: null, label: `${tag} staff`, permissions: [...ROLE_PERMISSIONS.booking_staff, "bookings:assign"] };
const noRole: Actor = { id: null, label: `${tag} none`, permissions: [] };
let destA = "", destB = "", customerId = "";

const base = { durationDays: 4, durationNights: 3, currencyCode: "PKR", included: ["Hotel"], excluded: [] };
const audits = (id: string) => db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));

beforeAll(async () => {
  const [pk] = await db.select().from(s.countries).where(eq(s.countries.isoCode, "PK"));
  destA = (await createDestinationAdmin(admin, { name: `${tag} A`, countryId: pk.id })).id;
  destB = (await createDestinationAdmin(admin, { name: `${tag} B`, countryId: pk.id })).id;
  const [c] = await db.insert(s.customers).values({ fullName: `${tag} Customer`, phone: "0300 5550000", phoneNormalized: `${tag}`.replace(/\D/g, "") + "55", email: `${tag}@example.com` }).returning();
  customerId = c.id;
  const [i] = await db.insert(s.customTourInquiries).values({ reference: `${tag}-I`, customerId, departureCity: "Lahore", departureDate: "2031-05-01", returnDate: "2031-05-05", adults: 2, currencyCode: "PKR", estimatedTotalMinor: 100000 }).returning();
  await db.insert(s.inquiryDestinations).values({ inquiryId: i.id, destinationNameSnapshot: `${tag} Zebra Valley`, position: 0 });
  await db.insert(s.quotations).values({ reference: `${tag}-Q`, inquiryId: i.id, status: "accepted", currencyCode: "PKR", totalMinor: 5000 });
});
afterAll(async () => {
  await db.delete(s.quotations).where(like(s.quotations.reference, `${tag}%`));
  await db.delete(s.customTourInquiries).where(like(s.customTourInquiries.reference, `${tag}%`));
  await db.delete(s.customers).where(like(s.customers.fullName, `${tag}%`));
  await db.delete(s.tourPackages).where(like(s.tourPackages.title, `${tag}%`));
  await db.delete(s.destinations).where(like(s.destinations.name, `${tag}%`));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
});

describe("packages", () => {
  it("creates with a built slug, audits it, and refuses publishing before a destination exists", async () => {
    const p = await pkg.createPackageAdmin(manager, { ...base, title: `${tag} Escape` });
    expect(p.slug).toContain(tag);
    expect((await audits(p.id)).map((a) => a.action)).toContain("package.create");
    await expect(pkg.setPackagePublished(manager, p.id, true)).rejects.toThrow(/destination/i);
    await expect(pkg.createPackageAdmin(manager, { ...base, title: `${tag} Pub`, isPublished: true })).rejects.toThrow();
  });
  it("validates nights, currency and money", async () => {
    await expect(pkg.createPackageAdmin(admin, { ...base, title: `${tag} X`, durationNights: 9 })).rejects.toMatchObject({ fieldErrors: { durationNights: expect.anything() } });
    await expect(pkg.createPackageAdmin(admin, { ...base, title: `${tag} X`, currencyCode: "ZZZ" })).rejects.toThrow();
    await expect(pkg.createPackageAdmin(admin, { ...base, title: `${tag} X`, startingPriceMinor: -5 })).rejects.toThrow();
  });
  it("manages destinations in order, publishes, locks the slug, and keeps one destination while published", async () => {
    const p = await pkg.createPackageAdmin(admin, { ...base, title: `${tag} Ordered`, startingPriceMinor: 1500000 });
    await pkg.setPackageDestinations(admin, p.id, [destB, destA]);
    expect((await pkg.getPackageAdmin(admin, p.id))!.destinations.map((d) => d.id)).toEqual([destB, destA]);
    await expect(pkg.setPackageDestinations(admin, p.id, [destA, destA])).rejects.toThrow();
    await expect(pkg.setPackageDestinations(admin, p.id, ["00000000-0000-4000-8000-000000000000"])).rejects.toThrow();
    await pkg.setPackagePublished(admin, p.id, true);
    await expect(pkg.setPackageDestinations(admin, p.id, [])).rejects.toThrow(/published/i);
    await expect(pkg.updatePackageAdmin(admin, p.id, { ...base, title: p.title, slug: `${tag}-new-slug`, isPublished: true })).rejects.toMatchObject({ code: "CONFLICT" });
    await pkg.setPackageFeatured(admin, p.id, true);
    expect((await pkg.getPackageAdmin(admin, p.id))!.isFeatured).toBe(true);
  });
  it("itinerary: renumbered strictly, limited to the package length, and the length cannot drop below it", async () => {
    const p = await pkg.createPackageAdmin(admin, { ...base, title: `${tag} Itin` });
    await pkg.replacePackageItinerary(admin, p.id, [{ dayNumber: 1, title: "Arrive" }, { dayNumber: 2, title: "Explore", description: "Lake" }]);
    expect((await pkg.getPackageAdmin(admin, p.id))!.itinerary).toHaveLength(2);
    await expect(pkg.replacePackageItinerary(admin, p.id, [{ dayNumber: 1, title: "a" }, { dayNumber: 3, title: "b" }])).rejects.toThrow(/without gaps/);
    await expect(pkg.replacePackageItinerary(admin, p.id, Array.from({ length: 5 }, (_, i) => ({ dayNumber: i + 1, title: "d" })))).rejects.toThrow(/lasts 4/);
    await expect(pkg.updatePackageAdmin(admin, p.id, { ...base, title: p.title, durationDays: 1, durationNights: 0 })).rejects.toMatchObject({ fieldErrors: { durationDays: expect.anything() } });
  });
  it("partial edits keep everything else; list, search and soft delete work and are audited", async () => {
    const p = await pkg.createPackageAdmin(admin, { ...base, title: `${tag} Delete me` });
    const upd = await pkg.updatePackageAdmin(admin, p.id, { ...base, title: `${tag} Renamed`, included: ["Hotel", "Meals"] });
    expect(upd.included).toEqual(["Hotel", "Meals"]);
    expect((await pkg.listPackagesAdmin(admin, { q: `${tag} Renamed` })).map((r) => r.id)).toContain(p.id);
    await pkg.deletePackageAdmin(admin, p.id);
    expect(await pkg.getPackageAdmin(admin, p.id)).toBeNull();
    expect((await audits(p.id)).map((a) => a.action)).toEqual(expect.arrayContaining(["package.update", "package.delete"]));
    await expect(pkg.deletePackageAdmin(admin, p.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("refuses deleting a package that an upcoming tour uses", async () => {
    const p = await pkg.createPackageAdmin(admin, { ...base, title: `${tag} Used` });
    const [city] = await db.select().from(s.cities).limit(1);
    const [t] = await db.insert(s.scheduledTours).values({ slug: `${tag}-tour`, packageId: p.id, title: `${tag} tour`, tourType: "group", destinationId: destA, departureCityId: city.id,
      departureDate: "2033-01-01", returnDate: "2033-01-04", durationDays: 4, totalSeats: 10, pricePerPersonMinor: 100, currencyCode: "PKR", status: "booking_open" } as never).returning();
    await expect(pkg.deletePackageAdmin(admin, p.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await db.delete(s.scheduledTours).where(eq(s.scheduledTours.id, t.id));
  });
  it("bad ids behave like not found; permissions are enforced", async () => {
    expect(await pkg.getPackageAdmin(admin, "nope")).toBeNull();
    await expect(pkg.updatePackageAdmin(admin, "nope", { ...base, title: "xx" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(pkg.createPackageAdmin(staff, { ...base, title: `${tag} no` })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(pkg.deletePackageAdmin(staff, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(pkg.listPackagesAdmin(noRole)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await pkg.listPackagesAdmin(staff)).toBeTruthy();
  });
  it("a published package reaches the public site and a hidden one does not", async () => {
    const { getPublicPackage } = await import("@/server/public/packages");
    const p = await pkg.createPackageAdmin(admin, { ...base, title: `${tag} Public` });
    await pkg.setPackageDestinations(admin, p.id, [destA]);
    expect(await getPublicPackage(p.slug)).toBeNull();
    await pkg.setPackagePublished(admin, p.id, true);
    expect((await getPublicPackage(p.slug))?.pkg.title).toBe(`${tag} Public`);
    await pkg.setPackagePublished(admin, p.id, false);
    expect(await getPublicPackage(p.slug)).toBeNull();
  });
});

describe("customers", () => {
  it("searches by name, phone digits and email, with history", async () => {
    expect((await cus.listCustomers(staff, { q: `${tag} Customer` })).rows[0]).toMatchObject({ id: customerId, inquiries: 1, bookings: 0 });
    expect((await cus.listCustomers(staff, { q: `${tag}@example.com` })).total).toBe(1);
    expect((await cus.listCustomers(staff, { q: "%" })).rows.every((r) => /%/.test(r.fullName + r.phone + (r.email ?? "")))).toBe(true);
    const d = await cus.getCustomerDetail(staff, customerId);
    expect(d!.inquiries).toHaveLength(1);
    expect(d!.quotations[0]).toMatchObject({ status: "accepted", totalMinor: 5000 });
  });
  it("unknown ids are null, paging is clamped, no permission is refused", async () => {
    expect(await cus.getCustomerDetail(staff, "bad")).toBeNull();
    expect((await cus.listCustomers(staff, { page: -4 })).page).toBe(1);
    await expect(cus.listCustomers(noRole)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(cus.getCustomerDetail(noRole, customerId)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("audit log viewer", () => {
  it("only Super Admin can read; filters, paging and bad input are safe", async () => {
    await expect(listAuditLogs(manager, parseAuditFilters({}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listAuditLogs(staff, parseAuditFilters({}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    const r = await listAuditLogs(admin, parseAuditFilters({ q: tag, entityType: "package" }));
    expect(r.total).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.entityType === "package")).toBe(true);
    expect(r.entityTypes).toContain("package");
    const bad = parseAuditFilters({ page: "-3", from: "garbage", entityType: ["a", "b"], q: "x".repeat(500) });
    expect(bad).toMatchObject({ page: 1, from: null, q: "" });
    expect((await listAuditLogs(admin, parseAuditFilters({ q: "100%_" }))).total).toBe(0);
    expect((await listAuditLogs(admin, parseAuditFilters({ from: "2999-01-01" }))).rows).toHaveLength(0);
  });
  it("shows newest first and keeps the changes detail", async () => {
    const r = await listAuditLogs(admin, parseAuditFilters({ q: `${tag} Renamed` }));
    expect(r.rows.length).toBeGreaterThan(0);
    const times = r.rows.map((x) => x.createdAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });
});

describe("dashboard", () => {
  it("counts real records and shows only the areas the role may read", async () => {
    const d = await getDashboard(admin);
    expect(d.inquiries!.total).toBeGreaterThanOrEqual(1);
    expect(d.inquiries!.topDestinations.some((t) => t.name === `${tag} Zebra Valley`)).toBe(true);
    expect(d.quotations!.acceptedValue.find((v) => v.currency === "PKR")!.totalMinor).toBeGreaterThanOrEqual(5000);
    expect(d.customers!.total).toBeGreaterThanOrEqual(1);
    expect(d.trend).toHaveLength(6);
    expect(d.trend!.reduce((a, m) => a + m.inquiries, 0)).toBeGreaterThanOrEqual(1);
    expect(await getDashboard(noRole)).toEqual({ inquiries: null, quotations: null, bookings: null, tours: null, customers: null, trend: null });
    const m = await getDashboard({ ...noRole, permissions: ["customers:read"] });
    expect(m.customers).not.toBeNull(); expect(m.inquiries).toBeNull(); expect(m.quotations).toBeNull();
  });
  it("tour block counts only upcoming, on-sale tours", async () => {
    const d = await getDashboard(admin);
    expect(d.tours!.nextDepartures.every((t) => !["draft", "cancelled", "completed"].includes(t.status))).toBe(true);
  });
  it("chart bars scale to the largest value and never vanish for a small non-zero value", () => {
    expect(barPercent(10, 10)).toBe(100);
    expect(barPercent(1, 1000)).toBe(4);
    expect(barPercent(0, 10)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
  });
});
