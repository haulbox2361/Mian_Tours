import "server-only";
import { and, asc, eq, ilike, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { destinations, seasons, serviceRates, services } from "@/db/schema";
import { SERVICE_CATEGORIES, SERVICE_UNITS } from "@/lib/catalog-enums";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { diff, escapeLikeText, isUniqueViolation, isUuid, moneyMinorInput, optionalText, optionalUuid } from "./_shared";
import { assertCurrencyEnabled, assertSeasonExists, slugFor } from "./_catalog";


const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");
const sortOrder = z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0);

const serviceShape = z.object({
  slug: slugSchema.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(2, "Enter the service name").max(120),
  category: z.enum(SERVICE_CATEGORIES),
  description: optionalText(2000),
  pricingUnit: z.enum(SERVICE_UNITS),
  destinationId: optionalUuid,
  sortOrder,
  isActive: z.boolean().nullish().transform((v) => v ?? true),
});

async function assertDestination(id: string | null) {
  if (!id) return;
  const [d] = await db.select({ id: destinations.id }).from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).limit(1);
  if (!d) throw new AppError("Destination not found.", "VALIDATION", { destinationId: ["Unknown destination"] });
}

export async function listServicesAdmin(actor: Actor, opts: { q?: string } = {}) {
  requirePermission(actor, "services:read");
  const q = opts.q?.trim();
  return db.select({
    id: services.id, name: services.name, category: services.category, pricingUnit: services.pricingUnit, isActive: services.isActive, isSample: services.isSample,
    destinationName: destinations.name,
    baseRateMinor: sql<number | null>`(select r.price_minor from service_rates r where r.service_id = "services"."id" and r.season_id is null)`.mapWith((v) => (v === null ? null : Number(v))),
    baseRateCurrency: sql<string | null>`(select r.currency_code from service_rates r where r.service_id = "services"."id" and r.season_id is null)`,
    seasonalRateCount: sql<number>`(select count(*) from service_rates r where r.service_id = "services"."id" and r.season_id is not null)::int`.mapWith(Number),
  }).from(services).leftJoin(destinations, eq(destinations.id, services.destinationId))
    .where(and(isNull(services.deletedAt), q ? ilike(services.name, `%${escapeLikeText(q)}%`) : undefined))
    .orderBy(asc(services.category), asc(services.sortOrder), asc(services.name));
}

export async function getServiceAdmin(actor: Actor, id: string) {
  requirePermission(actor, "services:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(services).where(and(eq(services.id, id), isNull(services.deletedAt))).limit(1);
  if (!row) return null;
  const rates = await db.select({ rate: serviceRates, seasonName: seasons.name, seasonStart: seasons.startDate })
    .from(serviceRates).leftJoin(seasons, eq(seasons.id, serviceRates.seasonId)).where(eq(serviceRates.serviceId, id));
  const ordered = rates.map((r) => ({ ...r.rate, currencyCode: r.rate.currencyCode.trim(), seasonName: r.seasonName, seasonStart: r.seasonStart }))
    .sort((a, b) => (a.seasonId === null ? -1 : b.seasonId === null ? 1 : (a.seasonStart ?? "").localeCompare(b.seasonStart ?? "")));
  return { ...row, rates: ordered };
}

export async function createServiceAdmin(actor: Actor, raw: unknown) {
  requirePermission(actor, "services:write");
  const v = parseInput(serviceShape, raw);
  await assertDestination(v.destinationId);
  try {
    return await db.transaction(async (tx) => {
      const slug = await slugFor(tx, services, services.slug, v.slug, v.name);
      const [row] = await tx.insert(services).values({ ...v, slug, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "service.create", entityType: "service", entityId: row.id, summary: `Created service "${row.name}"` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updateServiceAdmin(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "services:write");
  if (!isUuid(id)) throw notFound("Service");
  const v = parseInput(serviceShape, raw);
  await assertDestination(v.destinationId);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(services).where(and(eq(services.id, id), isNull(services.deletedAt))).for("update");
      if (!before) throw notFound("Service");
      const set = { ...v, slug: v.slug ?? before.slug };
      const [row] = await tx.update(services).set(set).where(eq(services.id, id)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "service.update", entityType: "service", entityId: id, summary: `Updated service "${row.name}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function setServiceActive(actor: Actor, id: string, active: boolean) {
  requirePermission(actor, "services:write");
  if (!isUuid(id)) throw notFound("Service");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(services).set({ isActive: active }).where(and(eq(services.id, id), isNull(services.deletedAt))).returning();
    if (!row) throw notFound("Service");
    await writeAudit(tx, actor, { action: active ? "service.enable" : "service.disable", entityType: "service", entityId: id, summary: `${active ? "Enabled" : "Disabled"} service "${row.name}"` });
    return row;
  });
}

export async function deleteServiceAdmin(actor: Actor, id: string) {
  requirePermission(actor, "services:delete");
  if (!isUuid(id)) throw notFound("Service");
  await db.transaction(async (tx) => {
    const [row] = await tx.update(services).set({ deletedAt: new Date(), isActive: false }).where(and(eq(services.id, id), isNull(services.deletedAt))).returning();
    if (!row) throw notFound("Service");
    await writeAudit(tx, actor, { action: "service.delete", entityType: "service", entityId: id, summary: `Deleted service "${row.name}"` });
  });
}

const rateShape = z.object({
  seasonId: optionalUuid,
  priceMinor: moneyMinorInput.min(1, "Enter a price above zero"),
  currencyCode: z.string().trim().length(3, "Choose a currency").transform((s) => s.toUpperCase()),
});

/** Base rate when no season is given, otherwise that season's rate. Saving again for the same season and currency replaces the price. */
export async function setServiceRate(actor: Actor, serviceId: string, raw: unknown) {
  requirePermission(actor, "services:write");
  const v = parseInput(rateShape, raw);
  if (!isUuid(serviceId)) throw notFound("Service");
  await assertCurrencyEnabled(v.currencyCode);
  await assertSeasonExists(v.seasonId);
  try {
    return await db.transaction(async (tx) => {
      const [svc] = await tx.select({ id: services.id, name: services.name }).from(services).where(and(eq(services.id, serviceId), isNull(services.deletedAt))).for("update");
      if (!svc) throw notFound("Service");
      const [existing] = await tx.select().from(serviceRates).where(and(eq(serviceRates.serviceId, serviceId), eq(serviceRates.currencyCode, v.currencyCode), v.seasonId ? eq(serviceRates.seasonId, v.seasonId) : isNull(serviceRates.seasonId))).for("update");
      const [row] = existing
        ? await tx.update(serviceRates).set({ priceMinor: v.priceMinor, currencyCode: v.currencyCode }).where(eq(serviceRates.id, existing.id)).returning()
        : await tx.insert(serviceRates).values({ serviceId, seasonId: v.seasonId, priceMinor: v.priceMinor, currencyCode: v.currencyCode }).returning();
      await writeAudit(tx, actor, {
        action: existing ? "service.rate.update" : "service.rate.create", entityType: "service", entityId: serviceId,
        summary: `${existing ? "Changed" : "Added"} ${v.seasonId ? "seasonal" : "base"} rate for "${svc.name}"`,
        changes: { seasonId: v.seasonId, from: existing ? existing.priceMinor : null, to: v.priceMinor, currencyCode: v.currencyCode },
      });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("A rate for this season already exists. Reload and try again.", "CONFLICT");
    throw err;
  }
}

export async function deleteServiceRate(actor: Actor, serviceId: string, rateId: string) {
  requirePermission(actor, "services:write");
  if (!isUuid(serviceId) || !isUuid(rateId)) throw notFound("Rate");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(serviceRates).where(and(eq(serviceRates.id, rateId), eq(serviceRates.serviceId, serviceId))).returning();
    if (!row) throw notFound("Rate");
    await writeAudit(tx, actor, { action: "service.rate.delete", entityType: "service", entityId: serviceId, summary: `Removed ${row.seasonId ? "seasonal" : "base"} service rate`, changes: { seasonId: row.seasonId, priceMinor: row.priceMinor } });
  });
}
