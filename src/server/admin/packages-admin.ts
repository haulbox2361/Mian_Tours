import "server-only";
import { and, asc, eq, ilike, isNull, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { destinations, packageItineraryDays, scheduledTours, tourPackageDestinations, tourPackages } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { assertCurrencyEnabled, slugFor } from "./_catalog";
import { diff, escapeLikeText, isUniqueViolation, isUuid, lineList, moneyMinorInput, optionalHttpsUrl, optionalText } from "./_shared";

const notFound = () => new AppError("Package not found.", "NOT_FOUND");
const flag = (fallback: boolean) => z.boolean().nullish().transform((v) => v ?? fallback);

const packageShape = z.object({
  slug: slugSchema.nullish().transform((v) => v ?? null),
  title: z.string().trim().min(2, "Enter the package title").max(150),
  summary: optionalText(500),
  description: optionalText(10_000),
  durationDays: z.number().int().min(1, "At least 1 day").max(60),
  durationNights: z.number().int().min(0).max(60),
  /** Empty = "price on request". */
  startingPriceMinor: moneyMinorInput.nullish().transform((v) => v ?? null),
  currencyCode: z.string().length(3).default("PKR"),
  included: lineList(),
  excluded: lineList(),
  coverImageUrl: optionalHttpsUrl,
  seoTitle: optionalText(120),
  seoDescription: optionalText(300),
  sortOrder: z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0),
  isPublished: flag(false),
  isFeatured: flag(false),
}).refine((v) => v.durationNights <= v.durationDays, { message: "Nights cannot be more than days", path: ["durationNights"] });
export type PackageAdminInput = z.input<typeof packageShape>;

export async function listPackagesAdmin(actor: Actor, opts: { q?: string } = {}) {
  requirePermission(actor, "packages:read");
  const q = opts.q?.trim();
  const like = q ? `%${escapeLikeText(q)}%` : null;
  return db.select({
    id: tourPackages.id, slug: tourPackages.slug, title: tourPackages.title, durationDays: tourPackages.durationDays, durationNights: tourPackages.durationNights,
    startingPriceMinor: tourPackages.startingPriceMinor, currencyCode: tourPackages.currencyCode, isPublished: tourPackages.isPublished, isFeatured: tourPackages.isFeatured, isSample: tourPackages.isSample,
    destinationCount: sql<number>`(select count(*) from tour_package_destinations d where d.package_id = "tour_packages"."id")::int`.mapWith(Number),
  }).from(tourPackages)
    .where(and(isNull(tourPackages.deletedAt), like ? or(ilike(tourPackages.title, like), ilike(tourPackages.slug, like)) : undefined))
    .orderBy(asc(tourPackages.sortOrder), asc(tourPackages.title));
}

export async function getPackageAdmin(actor: Actor, id: string) {
  requirePermission(actor, "packages:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).limit(1);
  if (!row) return null;
  const [dests, itinerary] = await Promise.all([
    db.select({ id: destinations.id, name: destinations.name, isPublished: destinations.isPublished }).from(tourPackageDestinations)
      .innerJoin(destinations, eq(destinations.id, tourPackageDestinations.destinationId))
      .where(eq(tourPackageDestinations.packageId, id)).orderBy(asc(tourPackageDestinations.position)),
    db.select().from(packageItineraryDays).where(eq(packageItineraryDays.packageId, id)).orderBy(asc(packageItineraryDays.dayNumber)),
  ]);
  return { ...row, destinations: dests, itinerary };
}

export async function createPackageAdmin(actor: Actor, raw: unknown) {
  requirePermission(actor, "packages:write");
  const v = parseInput(packageShape, raw);
  await assertCurrencyEnabled(v.currencyCode);
  if (v.isPublished) throw new AppError("Add at least one destination first, then publish.", "VALIDATION", { isPublished: ["Save first, add destinations, then publish"] });
  try {
    return await db.transaction(async (tx) => {
      const slug = await slugFor(tx, tourPackages, tourPackages.slug, v.slug, v.title);
      const [row] = await tx.insert(tourPackages).values({ ...v, slug, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "package.create", entityType: "package", entityId: row.id, summary: `Created package "${row.title}"` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updatePackageAdmin(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "packages:write");
  if (!isUuid(id)) throw notFound();
  const v = parseInput(packageShape, raw);
  await assertCurrencyEnabled(v.currencyCode);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).for("update");
      if (!before) throw notFound();
      const slug = v.slug ?? before.slug;
      if (slug !== before.slug && before.isPublished) throw new AppError("The URL name of a published package cannot change. Unpublish it first.", "CONFLICT", { slug: ["Locked while published"] });
      const [{ days, destCount }] = await tx.select({
        days: sql<number>`coalesce((select max(day_number) from package_itinerary_days where package_id = ${id}), 0)::int`,
        destCount: sql<number>`(select count(*) from tour_package_destinations where package_id = ${id})::int`,
      }).from(sql`(select 1) x`);
      if (v.durationDays < days) throw new AppError(`The itinerary already has ${days} day(s). Shorten it first.`, "VALIDATION", { durationDays: ["Shorter than the itinerary"] });
      if (v.isPublished && destCount === 0) throw new AppError("Add at least one destination before publishing.", "VALIDATION", { isPublished: ["No destinations yet"] });
      const set = { ...v, slug };
      const [row] = await tx.update(tourPackages).set(set).where(eq(tourPackages.id, id)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "package.update", entityType: "package", entityId: id, summary: `Updated package "${row.title}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function setPackagePublished(actor: Actor, id: string, published: boolean) {
  requirePermission(actor, "packages:write");
  if (!isUuid(id)) throw notFound();
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).for("update");
    if (!p) throw notFound();
    if (published) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(tourPackageDestinations).where(eq(tourPackageDestinations.packageId, id));
      if (n === 0) throw new AppError("Add at least one destination before publishing.", "VALIDATION");
    }
    const [row] = await tx.update(tourPackages).set({ isPublished: published }).where(eq(tourPackages.id, id)).returning();
    await writeAudit(tx, actor, { action: published ? "package.publish" : "package.unpublish", entityType: "package", entityId: id, summary: `${published ? "Published" : "Unpublished"} "${row.title}"` });
    return row;
  });
}

export async function setPackageFeatured(actor: Actor, id: string, featured: boolean) {
  requirePermission(actor, "packages:write");
  if (!isUuid(id)) throw notFound();
  return db.transaction(async (tx) => {
    const [row] = await tx.update(tourPackages).set({ isFeatured: featured }).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).returning();
    if (!row) throw notFound();
    await writeAudit(tx, actor, { action: featured ? "package.feature" : "package.unfeature", entityType: "package", entityId: id, summary: `${featured ? "Featured" : "Unfeatured"} "${row.title}"` });
    return row;
  });
}

/** Soft delete. Refused while upcoming tours are based on the package. */
export async function deletePackageAdmin(actor: Actor, id: string) {
  requirePermission(actor, "packages:delete");
  if (!isUuid(id)) throw notFound();
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).for("update");
    if (!p) throw notFound();
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(scheduledTours)
      .where(and(eq(scheduledTours.packageId, id), isNull(scheduledTours.deletedAt), notInArray(scheduledTours.status, ["cancelled", "completed"])));
    if (n > 0) throw new AppError(`${n} upcoming tour(s) are based on this package. Cancel or change them first.`, "CONFLICT");
    await tx.update(tourPackages).set({ deletedAt: new Date(), isPublished: false, isFeatured: false }).where(eq(tourPackages.id, id));
    await writeAudit(tx, actor, { action: "package.delete", entityType: "package", entityId: id, summary: `Deleted package "${p.title}"` });
  });
}

/** Replaces the ordered destination list. Unknown or deleted destinations are refused; a published package keeps at least one. */
export async function setPackageDestinations(actor: Actor, id: string, destinationIds: string[]) {
  requirePermission(actor, "packages:write");
  if (!isUuid(id)) throw notFound();
  const ids = parseInput(z.array(z.string().uuid()).max(30), destinationIds);
  if (new Set(ids).size !== ids.length) throw new AppError("A destination appears twice.", "VALIDATION");
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).for("update");
    if (!p) throw notFound();
    if (p.isPublished && ids.length === 0) throw new AppError("A published package needs at least one destination. Unpublish it first.", "VALIDATION");
    if (ids.length) {
      const found = await tx.select({ id: destinations.id }).from(destinations).where(and(isNull(destinations.deletedAt), sql`${destinations.id} in ${ids}`));
      if (found.length !== ids.length) throw new AppError("One of the destinations was not found.", "VALIDATION");
    }
    await tx.delete(tourPackageDestinations).where(eq(tourPackageDestinations.packageId, id));
    if (ids.length) await tx.insert(tourPackageDestinations).values(ids.map((destinationId, position) => ({ packageId: id, destinationId, position })));
    await writeAudit(tx, actor, { action: "package.destinations", entityType: "package", entityId: id, summary: `Destinations set to ${ids.length}` });
  });
}

const itineraryInput = z.array(z.object({
  dayNumber: z.number().int().min(1).max(60), title: z.string().trim().min(1, "Give every day a title").max(150), description: optionalText(2000),
})).max(60);

/** Replaces the whole itinerary. Days are 1..n without gaps and fit within the package length. */
export async function replacePackageItinerary(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "packages:write");
  if (!isUuid(id)) throw notFound();
  const days = parseInput(itineraryInput, raw).sort((a, b) => a.dayNumber - b.dayNumber);
  days.forEach((d, i) => { if (d.dayNumber !== i + 1) throw new AppError("Itinerary days must be numbered 1, 2, 3 without gaps or repeats.", "VALIDATION"); });
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(tourPackages).where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt))).for("update");
    if (!p) throw notFound();
    if (days.length > p.durationDays) throw new AppError(`This package lasts ${p.durationDays} day(s); the itinerary has ${days.length}.`, "VALIDATION");
    await tx.delete(packageItineraryDays).where(eq(packageItineraryDays.packageId, id));
    if (days.length) await tx.insert(packageItineraryDays).values(days.map((d) => ({ packageId: id, ...d })));
    await writeAudit(tx, actor, { action: "package.itinerary", entityType: "package", entityId: id, summary: `Itinerary set to ${days.length} day(s)` });
  });
}
