import "server-only";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { destinations, hotelImages, hotels, roomRates, roomTypes, seasons } from "@/db/schema";
import { HOTEL_CATEGORIES } from "@/lib/catalog-enums";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { diff, escapeLikeText, isUniqueViolation, isUuid, lineList, moneyMinorInput, optionalHttpsUrl, optionalText, optionalUuid } from "./_shared";
import { assertCurrencyEnabled, assertSeasonExists, slugFor } from "./_catalog";


const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");
const sortOrder = z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0);
const flag = (fallback: boolean) => z.boolean().nullish().transform((v) => v ?? fallback);

/* ------------------------------------------------------------------ hotels */

const hotelShape = z.object({
  slug: slugSchema.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(2, "Enter the hotel name").max(150),
  destinationId: z.string().uuid("Choose a destination"),
  category: z.enum(HOTEL_CATEGORIES),
  description: optionalText(5000),
  address: optionalText(300),
  starRating: z.number().int().min(1, "1 to 5 stars").max(5, "1 to 5 stars").nullish().transform((v) => v ?? null),
  amenities: lineList(40, 80),
  coverImageUrl: optionalHttpsUrl,
  sortOrder,
  isActive: flag(true),
});
export const hotelAdminInput = hotelShape;

async function assertDestinationExists(id: string) {
  const [d] = await db.select({ id: destinations.id }).from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).limit(1);
  if (!d) throw new AppError("Destination not found.", "VALIDATION", { destinationId: ["Unknown destination"] });
}

export async function listHotelsAdmin(actor: Actor, opts: { q?: string; destinationId?: string | null } = {}) {
  requirePermission(actor, "hotels:read");
  const q = opts.q?.trim();
  return db.select({
    id: hotels.id, name: hotels.name, category: hotels.category, starRating: hotels.starRating, isActive: hotels.isActive, isSample: hotels.isSample,
    destinationId: hotels.destinationId, destinationName: destinations.name,
    roomTypeCount: sql<number>`(select count(*) from room_types r where r.hotel_id = "hotels"."id" and r.deleted_at is null)::int`.mapWith(Number),
    unpricedRooms: sql<number>`(select count(*) from room_types r where r.hotel_id = "hotels"."id" and r.deleted_at is null and not exists (select 1 from room_rates rr where rr.room_type_id = r.id and rr.season_id is null))::int`.mapWith(Number),
  }).from(hotels).innerJoin(destinations, eq(destinations.id, hotels.destinationId))
    .where(and(isNull(hotels.deletedAt),
      opts.destinationId && isUuid(opts.destinationId) ? eq(hotels.destinationId, opts.destinationId) : undefined,
      q ? or(ilike(hotels.name, `%${escapeLikeText(q)}%`), ilike(destinations.name, `%${escapeLikeText(q)}%`)) : undefined))
    .orderBy(asc(destinations.name), asc(hotels.sortOrder), asc(hotels.name));
}

export async function getHotelAdmin(actor: Actor, id: string) {
  requirePermission(actor, "hotels:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(hotels).where(and(eq(hotels.id, id), isNull(hotels.deletedAt))).limit(1);
  if (!row) return null;
  const [images, rooms] = await Promise.all([
    db.select().from(hotelImages).where(eq(hotelImages.hotelId, id)).orderBy(asc(hotelImages.sortOrder), asc(hotelImages.createdAt)),
    db.select({
      room: roomTypes,
      baseRateMinor: sql<number | null>`(select rr.price_minor from room_rates rr where rr.room_type_id = "room_types"."id" and rr.season_id is null)`.mapWith((v) => (v === null ? null : Number(v))),
      baseRateCurrency: sql<string | null>`(select rr.currency_code from room_rates rr where rr.room_type_id = "room_types"."id" and rr.season_id is null)`,
      seasonalRateCount: sql<number>`(select count(*) from room_rates rr where rr.room_type_id = "room_types"."id" and rr.season_id is not null)::int`.mapWith(Number),
    }).from(roomTypes).where(and(eq(roomTypes.hotelId, id), isNull(roomTypes.deletedAt))).orderBy(asc(roomTypes.sortOrder), asc(roomTypes.name)),
  ]);
  return { ...row, images, rooms: rooms.map((r) => ({ ...r.room, baseRateMinor: r.baseRateMinor, baseRateCurrency: r.baseRateCurrency?.trim() ?? null, seasonalRateCount: r.seasonalRateCount })) };
}

export async function createHotelAdmin(actor: Actor, raw: unknown) {
  requirePermission(actor, "hotels:write");
  const v = parseInput(hotelShape, raw);
  await assertDestinationExists(v.destinationId);
  try {
    return await db.transaction(async (tx) => {
      const slug = await slugFor(tx, hotels, hotels.slug, v.slug, v.name);
      const [row] = await tx.insert(hotels).values({ ...v, slug, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "hotel.create", entityType: "hotel", entityId: row.id, summary: `Created hotel "${row.name}"` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updateHotelAdmin(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(id)) throw notFound("Hotel");
  const v = parseInput(hotelShape, raw);
  await assertDestinationExists(v.destinationId);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(hotels).where(and(eq(hotels.id, id), isNull(hotels.deletedAt))).for("update");
      if (!before) throw notFound("Hotel");
      const set = { ...v, slug: v.slug ?? before.slug };
      const [row] = await tx.update(hotels).set(set).where(eq(hotels.id, id)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "hotel.update", entityType: "hotel", entityId: id, summary: `Updated hotel "${row.name}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function setHotelActive(actor: Actor, id: string, active: boolean) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(id)) throw notFound("Hotel");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(hotels).set({ isActive: active }).where(and(eq(hotels.id, id), isNull(hotels.deletedAt))).returning();
    if (!row) throw notFound("Hotel");
    await writeAudit(tx, actor, { action: active ? "hotel.enable" : "hotel.disable", entityType: "hotel", entityId: id, summary: `${active ? "Enabled" : "Disabled"} hotel "${row.name}"` });
    return row;
  });
}

/** Soft delete: saved inquiries and quotations keep their own copy of what was chosen. */
export async function deleteHotelAdmin(actor: Actor, id: string) {
  requirePermission(actor, "hotels:delete");
  if (!isUuid(id)) throw notFound("Hotel");
  await db.transaction(async (tx) => {
    const [h] = await tx.update(hotels).set({ deletedAt: new Date(), isActive: false }).where(and(eq(hotels.id, id), isNull(hotels.deletedAt))).returning();
    if (!h) throw notFound("Hotel");
    await tx.update(roomTypes).set({ deletedAt: new Date(), isAvailable: false }).where(and(eq(roomTypes.hotelId, id), isNull(roomTypes.deletedAt)));
    await writeAudit(tx, actor, { action: "hotel.delete", entityType: "hotel", entityId: id, summary: `Deleted hotel "${h.name}"` });
  });
}

/* ------------------------------------------------------------------ hotel photos */

const imageInput = z.object({ url: z.string().trim().url("Enter a full image link").refine((u) => u.startsWith("https://"), "Image links must start with https://"), altText: optionalText(200) });

export async function addHotelImage(actor: Actor, hotelId: string, raw: unknown) {
  requirePermission(actor, "hotels:write");
  const input = parseInput(imageInput, raw);
  if (!isUuid(hotelId)) throw notFound("Hotel");
  return db.transaction(async (tx) => {
    const [h] = await tx.select({ id: hotels.id }).from(hotels).where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt))).for("update");
    if (!h) throw notFound("Hotel");
    const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${hotelImages.sortOrder}), -1) + 1`.mapWith(Number) }).from(hotelImages).where(eq(hotelImages.hotelId, hotelId));
    const [img] = await tx.insert(hotelImages).values({ hotelId, ...input, sortOrder: next }).returning();
    await writeAudit(tx, actor, { action: "hotel.image.add", entityType: "hotel", entityId: hotelId, summary: "Added hotel photo" });
    return img;
  });
}

export async function removeHotelImage(actor: Actor, hotelId: string, imageId: string) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(hotelId) || !isUuid(imageId)) throw notFound("Photo");
  const res = await db.delete(hotelImages).where(and(eq(hotelImages.id, imageId), eq(hotelImages.hotelId, hotelId))).returning({ id: hotelImages.id });
  if (res.length === 0) throw notFound("Photo");
  await writeAudit(db, actor, { action: "hotel.image.remove", entityType: "hotel", entityId: hotelId, summary: "Removed hotel photo" });
}

export async function reorderHotelImages(actor: Actor, hotelId: string, orderedIds: string[]) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(hotelId)) throw notFound("Hotel");
  await db.transaction(async (tx) => {
    const current = await tx.select({ id: hotelImages.id }).from(hotelImages).where(eq(hotelImages.hotelId, hotelId)).for("update");
    if ([...current.map((c) => c.id)].sort().join() !== [...orderedIds].sort().join()) throw new AppError("The photo list changed. Reload and try again.", "CONFLICT");
    for (const [i, imgId] of orderedIds.entries()) await tx.update(hotelImages).set({ sortOrder: i }).where(eq(hotelImages.id, imgId));
    await writeAudit(tx, actor, { action: "hotel.image.reorder", entityType: "hotel", entityId: hotelId, summary: "Reordered hotel photos" });
  });
}

/* ------------------------------------------------------------------ room types */

const roomShape = z.object({
  name: z.string().trim().min(2, "Enter the room type name").max(120),
  description: optionalText(1000),
  maxOccupancy: z.number({ error: "Enter how many guests it sleeps" }).int().min(1, "At least 1").max(30, "At most 30"),
  bedConfiguration: optionalText(120),
  imageUrl: optionalHttpsUrl,
  isAvailable: flag(true),
  sortOrder,
});

export async function getRoomTypeAdmin(actor: Actor, hotelId: string, roomId: string) {
  requirePermission(actor, "hotels:read");
  if (!isUuid(hotelId) || !isUuid(roomId)) return null;
  const [row] = await db.select({ room: roomTypes, hotelName: hotels.name }).from(roomTypes).innerJoin(hotels, eq(hotels.id, roomTypes.hotelId))
    .where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId), isNull(roomTypes.deletedAt), isNull(hotels.deletedAt))).limit(1);
  if (!row) return null;
  const rates = await db.select({ rate: roomRates, seasonName: seasons.name, seasonStart: seasons.startDate, seasonEnd: seasons.endDate })
    .from(roomRates).leftJoin(seasons, eq(seasons.id, roomRates.seasonId)).where(eq(roomRates.roomTypeId, roomId));
  const ordered = rates.map((r) => ({ ...r.rate, currencyCode: r.rate.currencyCode.trim(), seasonName: r.seasonName, seasonStart: r.seasonStart, seasonEnd: r.seasonEnd }))
    .sort((a, b) => (a.seasonId === null ? -1 : b.seasonId === null ? 1 : (a.seasonStart ?? "").localeCompare(b.seasonStart ?? "")));
  return { ...row.room, hotelName: row.hotelName, rates: ordered };
}

export async function createRoomType(actor: Actor, hotelId: string, raw: unknown) {
  requirePermission(actor, "hotels:write");
  const v = parseInput(roomShape, raw);
  if (!isUuid(hotelId)) throw notFound("Hotel");
  return db.transaction(async (tx) => {
    const [h] = await tx.select({ id: hotels.id }).from(hotels).where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt))).for("update");
    if (!h) throw notFound("Hotel");
    const [row] = await tx.insert(roomTypes).values({ ...v, hotelId, isSample: false }).returning();
    await writeAudit(tx, actor, { action: "room.create", entityType: "room_type", entityId: row.id, summary: `Added room type "${row.name}"`, changes: { hotelId } });
    return row;
  });
}

export async function updateRoomType(actor: Actor, hotelId: string, roomId: string, raw: unknown) {
  requirePermission(actor, "hotels:write");
  const v = parseInput(roomShape, raw);
  if (!isUuid(hotelId) || !isUuid(roomId)) throw notFound("Room type");
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(roomTypes).where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId), isNull(roomTypes.deletedAt))).for("update");
    if (!before) throw notFound("Room type");
    const [row] = await tx.update(roomTypes).set(v).where(eq(roomTypes.id, roomId)).returning();
    const changes = diff(before, v);
    if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "room.update", entityType: "room_type", entityId: roomId, summary: `Updated room type "${row.name}"`, changes });
    return row;
  });
}

/** The availability switch is admin-controlled: there is no automatic room inventory (see the schema). */
export async function setRoomAvailable(actor: Actor, hotelId: string, roomId: string, available: boolean) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(hotelId) || !isUuid(roomId)) throw notFound("Room type");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(roomTypes).set({ isAvailable: available }).where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId), isNull(roomTypes.deletedAt))).returning();
    if (!row) throw notFound("Room type");
    await writeAudit(tx, actor, { action: available ? "room.available" : "room.unavailable", entityType: "room_type", entityId: roomId, summary: `Marked room type "${row.name}" ${available ? "available" : "unavailable"}` });
    return row;
  });
}

export async function deleteRoomType(actor: Actor, hotelId: string, roomId: string) {
  requirePermission(actor, "hotels:delete");
  if (!isUuid(hotelId) || !isUuid(roomId)) throw notFound("Room type");
  await db.transaction(async (tx) => {
    const [row] = await tx.update(roomTypes).set({ deletedAt: new Date(), isAvailable: false }).where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId), isNull(roomTypes.deletedAt))).returning();
    if (!row) throw notFound("Room type");
    await writeAudit(tx, actor, { action: "room.delete", entityType: "room_type", entityId: roomId, summary: `Deleted room type "${row.name}"` });
  });
}

/* ------------------------------------------------------------------ room rates (nightly price, base or seasonal) */

const rateShape = z.object({
  seasonId: optionalUuid,
  priceMinor: moneyMinorInput.min(1, "Enter a price above zero"),
  currencyCode: z.string().trim().length(3, "Choose a currency").transform((s) => s.toUpperCase()),
});

/**
 * Sets the nightly price for a room type: the base rate when no season is given, otherwise that season's rate.
 * Saving again for the same season and currency replaces the price.
 */
export async function setRoomRate(actor: Actor, hotelId: string, roomId: string, raw: unknown) {
  requirePermission(actor, "hotels:write");
  const v = parseInput(rateShape, raw);
  if (!isUuid(hotelId) || !isUuid(roomId)) throw notFound("Room type");
  await assertCurrencyEnabled(v.currencyCode);
  await assertSeasonExists(v.seasonId);
  try {
    return await db.transaction(async (tx) => {
      const [room] = await tx.select({ id: roomTypes.id, name: roomTypes.name }).from(roomTypes).where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId), isNull(roomTypes.deletedAt))).for("update");
      if (!room) throw notFound("Room type");
      const [existing] = await tx.select().from(roomRates).where(and(eq(roomRates.roomTypeId, roomId), eq(roomRates.currencyCode, v.currencyCode), v.seasonId ? eq(roomRates.seasonId, v.seasonId) : isNull(roomRates.seasonId))).for("update");
      const [row] = existing
        ? await tx.update(roomRates).set({ priceMinor: v.priceMinor, currencyCode: v.currencyCode }).where(eq(roomRates.id, existing.id)).returning()
        : await tx.insert(roomRates).values({ roomTypeId: roomId, seasonId: v.seasonId, priceMinor: v.priceMinor, currencyCode: v.currencyCode }).returning();
      await writeAudit(tx, actor, {
        action: existing ? "room.rate.update" : "room.rate.create", entityType: "room_type", entityId: roomId,
        summary: `${existing ? "Changed" : "Added"} ${v.seasonId ? "seasonal" : "base"} rate for "${room.name}"`,
        changes: { seasonId: v.seasonId, from: existing ? existing.priceMinor : null, to: v.priceMinor, currencyCode: v.currencyCode },
      });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("A rate for this season already exists. Reload and try again.", "CONFLICT");
    throw err;
  }
}

export async function deleteRoomRate(actor: Actor, hotelId: string, roomId: string, rateId: string) {
  requirePermission(actor, "hotels:write");
  if (!isUuid(hotelId) || !isUuid(roomId) || !isUuid(rateId)) throw notFound("Rate");
  await db.transaction(async (tx) => {
    const [room] = await tx.select({ id: roomTypes.id, name: roomTypes.name }).from(roomTypes).where(and(eq(roomTypes.id, roomId), eq(roomTypes.hotelId, hotelId))).limit(1);
    if (!room) throw notFound("Room type");
    const [row] = await tx.delete(roomRates).where(and(eq(roomRates.id, rateId), eq(roomRates.roomTypeId, roomId))).returning();
    if (!row) throw notFound("Rate");
    await writeAudit(tx, actor, { action: "room.rate.delete", entityType: "room_type", entityId: roomId, summary: `Removed ${row.seasonId ? "seasonal" : "base"} rate for "${room.name}"`, changes: { seasonId: row.seasonId, priceMinor: row.priceMinor } });
  });
}
