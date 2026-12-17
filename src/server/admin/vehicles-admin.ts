import "server-only";
import { and, asc, eq, ilike, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { destinations, seasons, vehicleRates, vehicles } from "@/db/schema";
import { VEHICLE_TYPES, PRICING_MODELS } from "@/lib/catalog-enums";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { diff, escapeLikeText, isUniqueViolation, isUuid, moneyMinorInput, optionalHttpsUrl, optionalText, optionalUuid } from "./_shared";
import { assertCurrencyEnabled, assertSeasonExists, slugFor } from "./_catalog";


const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");
const sortOrder = z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0);
const flag = (fallback: boolean) => z.boolean().nullish().transform((v) => v ?? fallback);

const vehicleShape = z.object({
  slug: slugSchema.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(2, "Enter the vehicle name").max(120),
  vehicleType: z.enum(VEHICLE_TYPES),
  description: optionalText(2000),
  passengerCapacity: z.number({ error: "Enter how many passengers it carries" }).int().min(1, "At least 1").max(100, "At most 100"),
  luggageCapacity: z.number().int().min(0).max(100).nullish().transform((v) => v ?? null),
  imageUrl: optionalHttpsUrl,
  isAvailable: flag(true),
  isActive: flag(true),
  sortOrder,
});

export async function listVehiclesAdmin(actor: Actor, opts: { q?: string } = {}) {
  requirePermission(actor, "transportation:read");
  const q = opts.q?.trim();
  return db.select({
    id: vehicles.id, name: vehicles.name, vehicleType: vehicles.vehicleType, passengerCapacity: vehicles.passengerCapacity,
    isActive: vehicles.isActive, isAvailable: vehicles.isAvailable, isSample: vehicles.isSample,
    rateCount: sql<number>`(select count(*) from vehicle_rates r where r.vehicle_id = "vehicles"."id")::int`.mapWith(Number),
  }).from(vehicles).where(and(isNull(vehicles.deletedAt), q ? ilike(vehicles.name, `%${escapeLikeText(q)}%`) : undefined))
    .orderBy(asc(vehicles.sortOrder), asc(vehicles.name));
}

export async function getVehicleAdmin(actor: Actor, id: string) {
  requirePermission(actor, "transportation:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(vehicles).where(and(eq(vehicles.id, id), isNull(vehicles.deletedAt))).limit(1);
  if (!row) return null;
  const rates = await db.select({ rate: vehicleRates, seasonName: seasons.name, destinationName: destinations.name })
    .from(vehicleRates).leftJoin(seasons, eq(seasons.id, vehicleRates.seasonId)).leftJoin(destinations, eq(destinations.id, vehicleRates.destinationId))
    .where(eq(vehicleRates.vehicleId, id)).orderBy(asc(vehicleRates.createdAt));
  return { ...row, rates: rates.map((r) => ({ ...r.rate, currencyCode: r.rate.currencyCode.trim(), seasonName: r.seasonName, destinationName: r.destinationName })) };
}

export async function createVehicleAdmin(actor: Actor, raw: unknown) {
  requirePermission(actor, "transportation:write");
  const v = parseInput(vehicleShape, raw);
  try {
    return await db.transaction(async (tx) => {
      const slug = await slugFor(tx, vehicles, vehicles.slug, v.slug, v.name);
      const [row] = await tx.insert(vehicles).values({ ...v, slug, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "vehicle.create", entityType: "vehicle", entityId: row.id, summary: `Created vehicle "${row.name}"` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updateVehicleAdmin(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "transportation:write");
  if (!isUuid(id)) throw notFound("Vehicle");
  const v = parseInput(vehicleShape, raw);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(vehicles).where(and(eq(vehicles.id, id), isNull(vehicles.deletedAt))).for("update");
      if (!before) throw notFound("Vehicle");
      const set = { ...v, slug: v.slug ?? before.slug };
      const [row] = await tx.update(vehicles).set(set).where(eq(vehicles.id, id)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "vehicle.update", entityType: "vehicle", entityId: id, summary: `Updated vehicle "${row.name}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

/** `active` hides the vehicle everywhere; `available` is the quick "not available right now" switch. */
export async function setVehicleFlag(actor: Actor, id: string, flagName: "isActive" | "isAvailable", value: boolean) {
  requirePermission(actor, "transportation:write");
  if (!isUuid(id)) throw notFound("Vehicle");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(vehicles).set({ [flagName]: value }).where(and(eq(vehicles.id, id), isNull(vehicles.deletedAt))).returning();
    if (!row) throw notFound("Vehicle");
    const word = flagName === "isActive" ? (value ? "Enabled" : "Disabled") : (value ? "Marked available" : "Marked unavailable");
    await writeAudit(tx, actor, { action: `vehicle.${flagName === "isActive" ? (value ? "enable" : "disable") : (value ? "available" : "unavailable")}`, entityType: "vehicle", entityId: id, summary: `${word}: "${row.name}"` });
    return row;
  });
}

export async function deleteVehicleAdmin(actor: Actor, id: string) {
  requirePermission(actor, "transportation:delete");
  if (!isUuid(id)) throw notFound("Vehicle");
  await db.transaction(async (tx) => {
    const [row] = await tx.update(vehicles).set({ deletedAt: new Date(), isActive: false, isAvailable: false }).where(and(eq(vehicles.id, id), isNull(vehicles.deletedAt))).returning();
    if (!row) throw notFound("Vehicle");
    await writeAudit(tx, actor, { action: "vehicle.delete", entityType: "vehicle", entityId: id, summary: `Deleted vehicle "${row.name}"` });
  });
}

/* ------------------------------------------------------------------ rates */

const vehicleRateShape = z.object({
  pricingModel: z.enum(PRICING_MODELS),
  priceMinor: moneyMinorInput.nullish().transform((v) => v ?? null),
  currencyCode: z.string().trim().length(3, "Choose a currency").transform((s) => s.toUpperCase()),
  seasonId: optionalUuid,
  routeLabel: optionalText(150),
  destinationId: optionalUuid,
  notes: optionalText(500),
}).superRefine((v, ctx) => {
  if (v.pricingModel !== "custom_quote" && (v.priceMinor === null || v.priceMinor < 1)) ctx.addIssue({ code: "custom", path: ["priceMinor"], message: "Enter a price above zero" });
});

/** custom_quote rates never carry a number: that is what makes the website say "Price on request". */
function rateRow(v: z.output<typeof vehicleRateShape>) {
  return { pricingModel: v.pricingModel, priceMinor: v.pricingModel === "custom_quote" ? null : v.priceMinor, currencyCode: v.currencyCode, seasonId: v.seasonId, routeLabel: v.routeLabel, destinationId: v.destinationId, notes: v.notes };
}

async function assertRateRefs(v: z.output<typeof vehicleRateShape>) {
  await assertCurrencyEnabled(v.currencyCode);
  await assertSeasonExists(v.seasonId);
  if (v.destinationId) {
    const [d] = await db.select({ id: destinations.id }).from(destinations).where(and(eq(destinations.id, v.destinationId), isNull(destinations.deletedAt))).limit(1);
    if (!d) throw new AppError("Destination not found.", "VALIDATION", { destinationId: ["Unknown destination"] });
  }
}

export async function saveVehicleRate(actor: Actor, vehicleId: string, rateId: string | null, raw: unknown) {
  requirePermission(actor, "transportation:write");
  const v = parseInput(vehicleRateShape, raw);
  if (!isUuid(vehicleId)) throw notFound("Vehicle");
  await assertRateRefs(v);
  const row = rateRow(v);
  return db.transaction(async (tx) => {
    const [veh] = await tx.select({ id: vehicles.id, name: vehicles.name }).from(vehicles).where(and(eq(vehicles.id, vehicleId), isNull(vehicles.deletedAt))).for("update");
    if (!veh) throw notFound("Vehicle");
    if (!rateId) {
      const [created] = await tx.insert(vehicleRates).values({ vehicleId, ...row }).returning();
      await writeAudit(tx, actor, { action: "vehicle.rate.create", entityType: "vehicle", entityId: vehicleId, summary: `Added ${row.pricingModel.replace(/_/g, " ")} rate for "${veh.name}"`, changes: row });
      return created;
    }
    if (!isUuid(rateId)) throw notFound("Rate");
    const [before] = await tx.select().from(vehicleRates).where(and(eq(vehicleRates.id, rateId), eq(vehicleRates.vehicleId, vehicleId))).for("update");
    if (!before) throw notFound("Rate");
    const [updated] = await tx.update(vehicleRates).set(row).where(eq(vehicleRates.id, rateId)).returning();
    const changes = diff(before, row);
    if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "vehicle.rate.update", entityType: "vehicle", entityId: vehicleId, summary: `Changed a rate for "${veh.name}"`, changes });
    return updated;
  });
}

export async function deleteVehicleRate(actor: Actor, vehicleId: string, rateId: string) {
  requirePermission(actor, "transportation:write");
  if (!isUuid(vehicleId) || !isUuid(rateId)) throw notFound("Rate");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(vehicleRates).where(and(eq(vehicleRates.id, rateId), eq(vehicleRates.vehicleId, vehicleId))).returning();
    if (!row) throw notFound("Rate");
    await writeAudit(tx, actor, { action: "vehicle.rate.delete", entityType: "vehicle", entityId: vehicleId, summary: "Removed a vehicle rate", changes: { pricingModel: row.pricingModel, priceMinor: row.priceMinor } });
  });
}
