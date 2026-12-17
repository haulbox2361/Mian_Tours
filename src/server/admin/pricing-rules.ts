import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { currencies, pricingAdjustments, roomRates, seasons, serviceRates, vehicleRates } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { PRICE_GROUPS } from "@/lib/pricing";
import { parseInput } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { diff, isUniqueViolation, isUuid, optionalDate, isoDate, optionalUuid } from "./_shared";

const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");

/* ------------------------------------------------------------------ pricing rules (fees, surcharges, discounts, taxes) */

const ruleShape = z.object({
  name: z.string().trim().min(2, "Give the rule a name customers will understand").max(120),
  kind: z.enum(["fee", "surcharge", "discount", "tax"]),
  calc: z.enum(["percent", "fixed"]),
  percentBp: z.number().int().min(1, "At least 0.01%").max(10_000, "At most 100%").nullish(),
  amountMinor: z.number().int().min(1, "Enter an amount above zero").max(100_000_000_000).nullish(),
  currencyCode: z.string().trim().length(3).transform((s) => s.toUpperCase()).nullish(),
  per: z.enum(["trip", "person"]).nullish(),
  appliesTo: z.array(z.enum(PRICE_GROUPS)).min(1, "Choose at least one price group"),
  seasonId: optionalUuid,
  code: z.string().trim().nullish().transform((v) => (v ? v : null)),
  validFrom: optionalDate,
  validTo: optionalDate,
  sortOrder: z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0),
  isActive: z.boolean().nullish().transform((v) => v ?? true),
});

export const ruleInput = ruleShape.superRefine((v, ctx) => {
  const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (v.calc === "percent" && v.percentBp == null) add("percentBp", "Enter a percentage");
  if (v.calc === "fixed" && v.amountMinor == null) add("amountMinor", "Enter an amount");
  if (v.calc === "fixed" && !v.currencyCode) add("currencyCode", "Choose a currency");
  if (v.code !== null) {
    if (v.kind !== "discount") add("code", "Promo codes can only be used on discounts");
    else if (!/^[A-Za-z0-9_-]{3,32}$/.test(v.code)) add("code", "3 to 32 letters, numbers, hyphens or underscores");
  }
  if (v.validFrom && v.validTo && v.validTo < v.validFrom) add("validTo", "Cannot be before the start date");
});
export type RuleInput = z.input<typeof ruleInput>;

/** Normalises the parsed input to exactly what the table's CHECK constraints allow. */
function toRow(v: z.output<typeof ruleInput>) {
  const percent = v.calc === "percent";
  return {
    name: v.name, kind: v.kind, calc: v.calc,
    percentBp: percent ? v.percentBp! : null,
    amountMinor: percent ? null : v.amountMinor!,
    currencyCode: percent ? null : v.currencyCode!,
    per: !percent && v.per === "person" ? "person" : "trip",
    appliesTo: v.appliesTo, seasonId: v.seasonId, code: v.code, validFrom: v.validFrom, validTo: v.validTo,
    sortOrder: v.sortOrder, isActive: v.isActive,
  };
}

async function assertRuleReferences(row: ReturnType<typeof toRow>) {
  if (row.currencyCode) {
    const [c] = await db.select({ ok: currencies.isActive }).from(currencies).where(eq(currencies.code, row.currencyCode)).limit(1);
    if (!c?.ok) throw new AppError("This currency is not enabled.", "VALIDATION", { currencyCode: ["Currency not enabled"] });
  }
  if (row.seasonId) {
    const [s] = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, row.seasonId)).limit(1);
    if (!s) throw new AppError("Season not found.", "VALIDATION", { seasonId: ["Unknown season"] });
  }
}

const codeTaken = () => new AppError("Another rule already uses this promo code.", "CONFLICT", { code: ["Already in use"] });

export async function listAdjustments(actor: Actor) {
  requirePermission(actor, "pricing:read");
  const rows = await db.select({ rule: pricingAdjustments, seasonName: seasons.name }).from(pricingAdjustments)
    .leftJoin(seasons, eq(seasons.id, pricingAdjustments.seasonId))
    .orderBy(asc(pricingAdjustments.sortOrder), asc(pricingAdjustments.name));
  return rows.map((r) => ({ ...r.rule, seasonName: r.seasonName }));
}

export async function getAdjustment(actor: Actor, id: string) {
  requirePermission(actor, "pricing:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(pricingAdjustments).where(eq(pricingAdjustments.id, id)).limit(1);
  return row ?? null;
}

export async function createAdjustment(actor: Actor, raw: unknown) {
  requirePermission(actor, "pricing:write");
  const row = toRow(parseInput(ruleInput, raw));
  await assertRuleReferences(row);
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(pricingAdjustments).values({ ...row, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "pricing.rule.create", entityType: "pricing_adjustment", entityId: created.id, summary: `Created ${row.kind} "${row.name}"`, changes: row });
      return created;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw codeTaken();
    throw err;
  }
}

/** Replaces the rule's settings with the submitted ones (the form always sends every field). */
export async function updateAdjustment(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Pricing rule");
  const row = toRow(parseInput(ruleInput, raw));
  await assertRuleReferences(row);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(pricingAdjustments).where(eq(pricingAdjustments.id, id)).for("update");
      if (!before) throw new AppError("Pricing rule not found.", "NOT_FOUND");
      const [updated] = await tx.update(pricingAdjustments).set(row).where(eq(pricingAdjustments.id, id)).returning();
      const changes = diff(before, row);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "pricing.rule.update", entityType: "pricing_adjustment", entityId: id, summary: `Updated ${row.kind} "${row.name}"`, changes });
      return updated;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw codeTaken();
    throw err;
  }
}

export async function setAdjustmentActive(actor: Actor, id: string, active: boolean) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Pricing rule");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(pricingAdjustments).set({ isActive: active }).where(eq(pricingAdjustments.id, id)).returning();
    if (!row) throw new AppError("Pricing rule not found.", "NOT_FOUND");
    await writeAudit(tx, actor, { action: active ? "pricing.rule.enable" : "pricing.rule.disable", entityType: "pricing_adjustment", entityId: id, summary: `${active ? "Enabled" : "Disabled"} "${row.name}"` });
    return row;
  });
}

/** Past estimates keep their own price snapshot, so deleting a rule never changes a saved inquiry. */
export async function deleteAdjustment(actor: Actor, id: string) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Pricing rule");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(pricingAdjustments).where(eq(pricingAdjustments.id, id)).returning();
    if (!row) throw new AppError("Pricing rule not found.", "NOT_FOUND");
    await writeAudit(tx, actor, { action: "pricing.rule.delete", entityType: "pricing_adjustment", entityId: id, summary: `Deleted ${row.kind} "${row.name}"`, changes: { name: row.name, kind: row.kind, code: row.code } });
  });
}

/* ------------------------------------------------------------------ seasons */

const seasonShape = z.object({
  name: z.string().trim().min(2).max(80),
  startDate: isoDate,
  endDate: isoDate,
  priority: z.number().int().min(0).max(100).nullish().transform((v) => v ?? 0),
  isActive: z.boolean().nullish().transform((v) => v ?? true),
});
export const seasonInput = seasonShape.refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "Cannot be before the start date" });

/** Seasons with how many rates and pricing rules depend on each (so deleting one cannot silently erase rates). */
export async function listSeasons(actor: Actor) {
  requirePermission(actor, "pricing:read");
  const rows = await db.select({
    season: seasons,
    // "seasons"."id" is written out: inside a sub-select drizzle would print the bare column name, which would match the inner table.
    rates: sql<number>`(select count(*) from room_rates r where r.season_id = "seasons"."id") + (select count(*) from vehicle_rates r where r.season_id = "seasons"."id") + (select count(*) from service_rates r where r.season_id = "seasons"."id")`.mapWith(Number),
    rules: sql<number>`(select count(*) from pricing_adjustments a where a.season_id = "seasons"."id")`.mapWith(Number),
  }).from(seasons).orderBy(asc(seasons.startDate), asc(seasons.name));
  return rows.map((r) => ({ ...r.season, rateCount: r.rates, ruleCount: r.rules }));
}

export async function getSeason(actor: Actor, id: string) {
  requirePermission(actor, "pricing:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(seasons).where(eq(seasons.id, id)).limit(1);
  return row ?? null;
}

export async function createSeason(actor: Actor, raw: unknown) {
  requirePermission(actor, "pricing:write");
  const v = parseInput(seasonInput, raw);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(seasons).values({ ...v, isSample: false }).returning();
    await writeAudit(tx, actor, { action: "season.create", entityType: "season", entityId: row.id, summary: `Created season "${row.name}"`, changes: v });
    return row;
  });
}

export async function updateSeason(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Season");
  const v = parseInput(seasonInput, raw);
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(seasons).where(eq(seasons.id, id)).for("update");
    if (!before) throw new AppError("Season not found.", "NOT_FOUND");
    const [row] = await tx.update(seasons).set(v).where(eq(seasons.id, id)).returning();
    const changes = diff(before, v);
    if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "season.update", entityType: "season", entityId: id, summary: `Updated season "${row.name}"`, changes });
    return row;
  });
}

export async function setSeasonActive(actor: Actor, id: string, active: boolean) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Season");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(seasons).set({ isActive: active }).where(eq(seasons.id, id)).returning();
    if (!row) throw new AppError("Season not found.", "NOT_FOUND");
    await writeAudit(tx, actor, { action: active ? "season.enable" : "season.disable", entityType: "season", entityId: id, summary: `${active ? "Enabled" : "Disabled"} season "${row.name}"` });
    return row;
  });
}

/** Refused while any room, vehicle or service rate or pricing rule uses the season: the database would delete those rates with it. */
export async function deleteSeason(actor: Actor, id: string) {
  requirePermission(actor, "pricing:write");
  if (!isUuid(id)) throw notFound("Season");
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(seasons).where(eq(seasons.id, id)).for("update");
    if (!s) throw new AppError("Season not found.", "NOT_FOUND");
    const count = async (t: typeof roomRates | typeof vehicleRates | typeof serviceRates | typeof pricingAdjustments) =>
      (await tx.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.seasonId, id)))[0].n;
    const used = (await count(roomRates)) + (await count(vehicleRates)) + (await count(serviceRates)) + (await count(pricingAdjustments));
    if (used > 0) throw new AppError(`This season is used by ${used} rate(s) or pricing rule(s). Disable it instead, or remove those first.`, "CONFLICT");
    await tx.delete(seasons).where(eq(seasons.id, id));
    await writeAudit(tx, actor, { action: "season.delete", entityType: "season", entityId: id, summary: `Deleted season "${s.name}"` });
  });
}
