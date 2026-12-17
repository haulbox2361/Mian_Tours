import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import * as dest from "@/server/admin/destinations-admin";
import * as hotel from "@/server/admin/hotels-admin";
import * as veh from "@/server/admin/vehicles-admin";
import * as svc from "@/server/admin/services-admin";
import { createTour } from "@/server/admin/tours";
import { createSeason, deleteSeason } from "@/server/admin/pricing-rules";
import { loadPlannerCatalog } from "@/server/planner/catalog";

const tag = `c4${Date.now()}`;
const admin: Actor = { id: null, label: `${tag} admin`, permissions: ["*"] };
const manager: Actor = { id: null, label: `${tag} manager`, permissions: ROLE_PERMISSIONS.manager };
const staff: Actor = { id: null, label: `${tag} staff`, permissions: ROLE_PERMISSIONS.booking_staff };
const audits = (id: string) => db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));
let countryId = "", regionId = "", cityId = "", otherRegionId = "";
let seasonId = "";

beforeAll(async () => {
  const [pk] = await db.select().from(s.countries).where(eq(s.countries.isoCode, "PK"));
  countryId = pk.id;
  const regs = await db.select().from(s.regions).where(eq(s.regions.countryId, countryId));
  regionId = regs[0].id;
  cityId = (await db.select().from(s.cities).where(eq(s.cities.regionId, regionId)))[0].id;
  // a region from a different country, to prove the mismatch is refused
  const [c2] = await db.insert(s.countries).values({ isoCode: "ZZ", name: `${tag} Elsewhere` }).returning();
  otherRegionId = (await db.insert(s.regions).values({ countryId: c2.id, name: `${tag} Region`, slug: `${tag}-reg` }).returning())[0].id;
  seasonId = (await createSeason(admin, { name: `${tag} summer`, startDate: "2032-06-01", endDate: "2032-08-31" })).id;
});
afterAll(async () => {
  await db.delete(s.scheduledTours).where(like(s.scheduledTours.slug, `${tag}%`));
  await db.delete(s.vehicles).where(like(s.vehicles.name, `${tag}%`));
  await db.delete(s.services).where(like(s.services.name, `${tag}%`));
  await db.delete(s.hotels).where(like(s.hotels.name, `${tag}%`));
  await db.delete(s.activities).where(like(s.activities.name, `${tag}%`));
  await db.delete(s.destinations).where(like(s.destinations.name, `${tag}%`));
  await db.delete(s.regions).where(eq(s.regions.id, otherRegionId));
  await db.delete(s.countries).where(eq(s.countries.isoCode, "ZZ"));
  await db.delete(s.seasons).where(like(s.seasons.name, `${tag}%`));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
  await pg.end();
});

const destInput = (over: Record<string, unknown> = {}) => ({ name: `${tag} Valley`, countryId, regionId, summary: "A valley", attractions: ["Lake", "Fort"], ...over });
let destId = "";

describe("destinations", () => {
  it("creates with a slug built from the name, unpublished, and audits it", async () => {
    const d = await dest.createDestinationAdmin(admin, destInput());
    destId = d.id;
    expect(d).toMatchObject({ slug: `${tag}-valley`, isPublished: false, isSample: false, attractions: ["Lake", "Fort"] });
    expect((await audits(d.id))[0]).toMatchObject({ action: "destination.create", actorLabel: admin.label });
    const twin = await dest.createDestinationAdmin(admin, destInput());
    expect(twin.slug).toBe(`${tag}-valley-2`);
  });
  it("validates fields and geography", async () => {
    await expect(dest.createDestinationAdmin(admin, destInput({ name: "x" }))).rejects.toMatchObject({ fieldErrors: { name: expect.any(Array) } });
    await expect(dest.createDestinationAdmin(admin, destInput({ coverImageUrl: "http://insecure.example/a.jpg" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(dest.createDestinationAdmin(admin, destInput({ regionId: otherRegionId }))).rejects.toMatchObject({ fieldErrors: { regionId: expect.any(Array) } });
    await expect(dest.createDestinationAdmin(admin, destInput({ cityId: crypto.randomUUID() }))).rejects.toMatchObject({ fieldErrors: { cityId: expect.any(Array) } });
    await expect(dest.createDestinationAdmin(admin, destInput({ slug: `${tag}-valley` }))).rejects.toMatchObject({ code: "CONFLICT", fieldErrors: { slug: expect.any(Array) } });
  });
  it("update replaces details, logs only what changed, and locks the URL name while published", async () => {
    const u = await dest.updateDestinationAdmin(admin, destId, destInput({ summary: "New summary", cityId }));
    expect(u).toMatchObject({ summary: "New summary", cityId, slug: `${tag}-valley` });
    const log = (await audits(destId)).find((a) => a.action === "destination.update")!;
    expect(Object.keys(log.changes as object).sort()).toEqual(["cityId", "summary"]);
    await dest.setDestinationPublished(admin, destId, true);
    await expect(dest.updateDestinationAdmin(admin, destId, destInput({ slug: `${tag}-renamed` }))).rejects.toMatchObject({ fieldErrors: { slug: expect.any(Array) } });
    await dest.setDestinationPublished(admin, destId, false);
  });
  it("manages gallery photos: add, order, reorder, remove, https only", async () => {
    const a = await dest.addDestinationImage(admin, destId, { url: "https://img.example/a.jpg", altText: "A" });
    const b = await dest.addDestinationImage(admin, destId, { url: "https://img.example/b.jpg", caption: "B" });
    expect([a.sortOrder, b.sortOrder]).toEqual([0, 1]);
    await expect(dest.addDestinationImage(admin, destId, { url: "http://img.example/c.jpg" })).rejects.toMatchObject({ code: "VALIDATION" });
    await dest.reorderDestinationImages(admin, destId, [b.id, a.id]);
    expect((await dest.getDestinationAdmin(admin, destId))!.images.map((i) => i.id)).toEqual([b.id, a.id]);
    await expect(dest.reorderDestinationImages(admin, destId, [a.id])).rejects.toMatchObject({ code: "CONFLICT" });
    await dest.removeDestinationImage(admin, destId, a.id);
    await expect(dest.removeDestinationImage(admin, destId, a.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await dest.getDestinationAdmin(admin, destId))!.images).toHaveLength(1);
  });
  it("manages activities for the destination and cannot touch another destination's", async () => {
    const act = await dest.saveActivity(admin, destId, null, { name: `${tag} Rafting`, isAdventure: true });
    expect(act).toMatchObject({ destinationId: destId, isAdventure: true, isActive: true, slug: `${tag}-rafting` });
    const upd = await dest.saveActivity(admin, destId, act.id, { name: `${tag} White-water rafting`, isAdventure: false, isActive: false });
    expect(upd).toMatchObject({ isAdventure: false, isActive: false, slug: act.slug });
    const other = await dest.createDestinationAdmin(admin, destInput({ name: `${tag} Other` }));
    await expect(dest.saveActivity(admin, other.id, act.id, { name: `${tag} Hijack` })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(dest.deleteActivity(admin, other.id, act.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await dest.deleteActivity(admin, destId, act.id);
    expect((await dest.getDestinationAdmin(admin, destId))!.activities).toHaveLength(0);
  });
  it("refuses to delete a destination that an upcoming tour uses, then deletes it when free", async () => {
    const city = (await db.select().from(s.cities).where(eq(s.cities.slug, "lahore")))[0].id;
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const t = await createTour(admin, { slug: `${tag}-t`, title: `${tag} tour`, destinationId: destId, departureCityId: city, departureDate: day(30), returnDate: day(31), pricePerPersonMinor: 100, totalSeats: 2 });
    await expect(dest.deleteDestinationAdmin(admin, destId)).rejects.toMatchObject({ code: "CONFLICT" });
    await db.update(s.scheduledTours).set({ status: "cancelled" }).where(eq(s.scheduledTours.id, t.id));
    await dest.deleteDestinationAdmin(admin, destId);
    expect(await dest.getDestinationAdmin(admin, destId)).toBeNull();
    expect((await dest.listDestinationsAdmin(admin)).map((d) => d.id)).not.toContain(destId);
  });
  it("enforces permissions", async () => {
    await expect(dest.createDestinationAdmin(staff, destInput({ name: `${tag} Nope` }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await dest.listDestinationsAdmin(staff)).length).toBeGreaterThan(0);
    await expect(dest.deleteDestinationAdmin(staff, destId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const d = await dest.createDestinationAdmin(manager, destInput({ name: `${tag} By manager` }));
    expect(d.id).toBeTruthy();
  });
});

describe("hotels, room types and rates", () => {
  let hotelId = "", roomId = "", dId = "";
  beforeAll(async () => { dId = (await dest.createDestinationAdmin(admin, destInput({ name: `${tag} Hotelville`, isPublished: true }))).id; });

  it("creates a hotel, validating the destination and star rating", async () => {
    const h = await hotel.createHotelAdmin(admin, { name: `${tag} Grand`, destinationId: dId, category: "resort", starRating: 4, amenities: ["Wi-Fi"] });
    hotelId = h.id;
    expect(h).toMatchObject({ slug: `${tag}-grand`, starRating: 4, isActive: true, isSample: false });
    await expect(hotel.createHotelAdmin(admin, { name: `${tag} Bad`, destinationId: dId, category: "resort", starRating: 6 })).rejects.toMatchObject({ fieldErrors: { starRating: expect.any(Array) } });
    await expect(hotel.createHotelAdmin(admin, { name: `${tag} Bad`, destinationId: crypto.randomUUID(), category: "resort" })).rejects.toMatchObject({ fieldErrors: { destinationId: expect.any(Array) } });
    await expect(hotel.createHotelAdmin(admin, { name: `${tag} Bad`, destinationId: dId, category: "palace" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("adds a room type with a base rate and a seasonal rate, replacing rather than duplicating", async () => {
    const r = await hotel.createRoomType(admin, hotelId, { name: "Deluxe", maxOccupancy: 2, bedConfiguration: "1 king" });
    roomId = r.id;
    await hotel.setRoomRate(admin, hotelId, roomId, { priceMinor: 1_500_000, currencyCode: "pkr" });
    await hotel.setRoomRate(admin, hotelId, roomId, { priceMinor: 2_000_000, currencyCode: "PKR", seasonId });
    await hotel.setRoomRate(admin, hotelId, roomId, { priceMinor: 1_600_000, currencyCode: "PKR" }); // replaces the base rate
    const room = (await hotel.getRoomTypeAdmin(admin, hotelId, roomId))!;
    expect(room.rates.map((x) => [x.seasonId, x.priceMinor])).toEqual([[null, 1_600_000], [seasonId, 2_000_000]]);
    const log = (await audits(roomId)).map((a) => a.action).sort();
    expect(log).toEqual(["room.create", "room.rate.create", "room.rate.create", "room.rate.update"].sort());
  });
  it("rejects bad rates", async () => {
    const bad = (raw: unknown) => hotel.setRoomRate(admin, hotelId, roomId, raw);
    await expect(bad({ priceMinor: 0, currencyCode: "PKR" })).rejects.toMatchObject({ fieldErrors: { priceMinor: expect.any(Array) } });
    await expect(bad({ priceMinor: 100, currencyCode: "USD" })).rejects.toMatchObject({ fieldErrors: { currencyCode: expect.any(Array) } });
    await expect(bad({ priceMinor: 100, currencyCode: "PKR", seasonId: crypto.randomUUID() })).rejects.toMatchObject({ fieldErrors: { seasonId: expect.any(Array) } });
    await expect(hotel.setRoomRate(admin, crypto.randomUUID(), roomId, { priceMinor: 100, currencyCode: "PKR" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("lists hotels with the base price status, and the customer-facing catalog sees the new data", async () => {
    const list = await hotel.listHotelsAdmin(admin, { q: tag });
    expect(list.find((h) => h.id === hotelId)).toMatchObject({ roomTypeCount: 1, unpricedRooms: 0 });
    const detail = (await hotel.getHotelAdmin(admin, hotelId))!;
    expect(detail.rooms[0]).toMatchObject({ baseRateMinor: 1_600_000, baseRateCurrency: "PKR", seasonalRateCount: 1 });
    const cat = await loadPlannerCatalog();
    expect(JSON.stringify(cat)).toContain(`${tag} Grand`);
  });
  it("the availability switch hides the room from customers; deleting a rate and a season in use are guarded", async () => {
    await hotel.setRoomAvailable(admin, hotelId, roomId, false);
    expect(JSON.stringify(await loadPlannerCatalog())).not.toContain("Deluxe\"");
    await hotel.setRoomAvailable(admin, hotelId, roomId, true);
    await expect(deleteSeason(admin, seasonId)).rejects.toMatchObject({ code: "CONFLICT" });
    const room = (await hotel.getRoomTypeAdmin(admin, hotelId, roomId))!;
    await hotel.deleteRoomRate(admin, hotelId, roomId, room.rates.find((r) => r.seasonId)!.id);
    await expect(hotel.deleteRoomRate(admin, hotelId, roomId, crypto.randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("manages hotel photos and a room cannot be edited through another hotel", async () => {
    const img = await hotel.addHotelImage(admin, hotelId, { url: "https://img.example/h.jpg" });
    expect(img.sortOrder).toBe(0);
    await hotel.removeHotelImage(admin, hotelId, img.id);
    const other = await hotel.createHotelAdmin(admin, { name: `${tag} Other hotel`, destinationId: dId, category: "budget" });
    await expect(hotel.updateRoomType(admin, other.id, roomId, { name: "Hijack", maxOccupancy: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(hotel.setRoomRate(admin, other.id, roomId, { priceMinor: 1, currencyCode: "PKR" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("soft-deletes a hotel together with its rooms, and enforces permissions", async () => {
    await expect(hotel.deleteHotelAdmin(staff, hotelId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(hotel.setRoomRate(staff, hotelId, roomId, { priceMinor: 1, currencyCode: "PKR" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await hotel.deleteHotelAdmin(manager, hotelId);
    expect(await hotel.getHotelAdmin(admin, hotelId)).toBeNull();
    expect(await hotel.getRoomTypeAdmin(admin, hotelId, roomId)).toBeNull();
  });
});

describe("vehicles and rates", () => {
  let vid = "";
  it("creates a vehicle and rates; custom-quote rates never keep a price", async () => {
    const v = await veh.createVehicleAdmin(admin, { name: `${tag} Hiace`, vehicleType: "hiace", passengerCapacity: 14 });
    vid = v.id;
    expect(v).toMatchObject({ slug: `${tag}-hiace`, isAvailable: true, isActive: true });
    const day = await veh.saveVehicleRate(admin, vid, null, { pricingModel: "per_day", priceMinor: 3_000_000, currencyCode: "PKR", routeLabel: "Islamabad to Hunza" });
    const quote = await veh.saveVehicleRate(admin, vid, null, { pricingModel: "custom_quote", priceMinor: 999, currencyCode: "PKR" });
    expect(quote.priceMinor).toBeNull();
    const edited = await veh.saveVehicleRate(admin, vid, day.id, { pricingModel: "per_km", priceMinor: 12_000, currencyCode: "PKR", seasonId });
    expect(edited).toMatchObject({ pricingModel: "per_km", priceMinor: 12_000, seasonId, routeLabel: null });
    expect((await veh.getVehicleAdmin(admin, vid))!.rates).toHaveLength(2);
  });
  it("validates", async () => {
    await expect(veh.createVehicleAdmin(admin, { name: `${tag} X`, vehicleType: "rocket", passengerCapacity: 2 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(veh.createVehicleAdmin(admin, { name: `${tag} X`, vehicleType: "suv", passengerCapacity: 0 })).rejects.toMatchObject({ fieldErrors: { passengerCapacity: expect.any(Array) } });
    await expect(veh.saveVehicleRate(admin, vid, null, { pricingModel: "per_day", priceMinor: null, currencyCode: "PKR" })).rejects.toMatchObject({ fieldErrors: { priceMinor: expect.any(Array) } });
    await expect(veh.saveVehicleRate(admin, vid, null, { pricingModel: "per_day", priceMinor: 1, currencyCode: "PKR", destinationId: crypto.randomUUID() })).rejects.toMatchObject({ fieldErrors: { destinationId: expect.any(Array) } });
    await expect(veh.saveVehicleRate(admin, vid, crypto.randomUUID(), { pricingModel: "per_day", priceMinor: 1, currencyCode: "PKR" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("the available switch hides it from customers; delete is soft; permissions hold", async () => {
    await veh.setVehicleFlag(admin, vid, "isAvailable", false);
    expect(JSON.stringify(await loadPlannerCatalog())).not.toContain(`${tag} Hiace`);
    await veh.setVehicleFlag(admin, vid, "isAvailable", true);
    expect(JSON.stringify(await loadPlannerCatalog())).toContain(`${tag} Hiace`);
    await expect(veh.deleteVehicleAdmin(staff, vid)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const r = (await veh.getVehicleAdmin(admin, vid))!.rates[0];
    await veh.deleteVehicleRate(admin, vid, r.id);
    await veh.deleteVehicleAdmin(admin, vid);
    expect(await veh.getVehicleAdmin(admin, vid)).toBeNull();
    expect((await audits(vid)).map((a) => a.action)).toContain("vehicle.delete");
  });
});

describe("services and rates", () => {
  let sid = "";
  it("creates a service, sets base and seasonal prices, replacing a repeated one", async () => {
    const x = await svc.createServiceAdmin(admin, { name: `${tag} Guide`, category: "guide", pricingUnit: "per_day" });
    sid = x.id;
    await svc.setServiceRate(admin, sid, { priceMinor: 500_000, currencyCode: "PKR" });
    await svc.setServiceRate(admin, sid, { priceMinor: 600_000, currencyCode: "PKR" });
    await svc.setServiceRate(admin, sid, { priceMinor: 800_000, currencyCode: "PKR", seasonId });
    const got = (await svc.getServiceAdmin(admin, sid))!;
    expect(got.rates.map((r) => [r.seasonId, r.priceMinor])).toEqual([[null, 600_000], [seasonId, 800_000]]);
    const row = (await svc.listServicesAdmin(admin, { q: tag })).find((r) => r.id === sid)!;
    expect(row).toMatchObject({ baseRateMinor: 600_000, seasonalRateCount: 1 });
  });
  it("validates, soft-deletes and enforces permissions", async () => {
    await expect(svc.createServiceAdmin(admin, { name: `${tag} Bad`, category: "spa", pricingUnit: "per_day" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(svc.createServiceAdmin(admin, { name: `${tag} Bad`, category: "guide", pricingUnit: "per_day", destinationId: crypto.randomUUID() })).rejects.toMatchObject({ fieldErrors: { destinationId: expect.any(Array) } });
    await expect(svc.setServiceRate(admin, sid, { priceMinor: 1, currencyCode: "USD" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(svc.setServiceRate(staff, sid, { priceMinor: 1, currencyCode: "PKR" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await svc.setServiceActive(admin, sid, false);
    expect(JSON.stringify(await loadPlannerCatalog())).not.toContain(`${tag} Guide`);
    await svc.deleteServiceAdmin(admin, sid);
    expect(await svc.getServiceAdmin(admin, sid)).toBeNull();
    await expect(svc.deleteServiceAdmin(admin, sid)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("treats malformed ids as not found rather than a database error", async () => {
    expect(await svc.getServiceAdmin(admin, "../x")).toBeNull();
    expect(await veh.getVehicleAdmin(admin, "x")).toBeNull();
    expect(await hotel.getHotelAdmin(admin, "x")).toBeNull();
    expect(await dest.getDestinationAdmin(admin, "x")).toBeNull();
    await expect(svc.setServiceActive(admin, "x", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
