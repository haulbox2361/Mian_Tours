import "server-only";
import { and, asc, eq, ilike, isNull, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { activities, cities, destinationImages, destinations, regions, scheduledTours, tourPackageDestinations, tourPackages, countries } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { diff, escapeLikeText, isUniqueViolation, isUuid, lineList, optionalHttpsUrl, optionalText, optionalUuid } from "./_shared";
import { slugFor } from "./_catalog";

const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");
const slugTaken = () => new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
const sortOrder = z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0);
const flag = (fallback: boolean) => z.boolean().nullish().transform((v) => v ?? fallback);

/* ------------------------------------------------------------------ destinations */

const destinationShape = z.object({
  /** Leave empty on create to build it from the name. */
  slug: slugSchema.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(2, "Enter the destination name").max(120),
  countryId: z.string().uuid("Choose a country"),
  regionId: optionalUuid,
  cityId: optionalUuid,
  summary: optionalText(500),
  description: optionalText(10_000),
  coverImageUrl: optionalHttpsUrl,
  attractions: lineList(50, 120),
  bestSeason: optionalText(200),
  travelInfo: optionalText(5000),
  seoTitle: optionalText(120),
  seoDescription: optionalText(300),
  sortOrder,
  isPublished: flag(false),
  isFeatured: flag(false),
});
export const destinationAdminInput = destinationShape;
export type DestinationAdminInput = z.input<typeof destinationShape>;

async function assertGeography(v: { countryId: string; regionId: string | null; cityId: string | null }) {
  const [country] = await db.select({ id: countries.id }).from(countries).where(eq(countries.id, v.countryId)).limit(1);
  if (!country) throw new AppError("Country not found.", "VALIDATION", { countryId: ["Unknown country"] });
  if (v.regionId) {
    const [r] = await db.select({ countryId: regions.countryId }).from(regions).where(eq(regions.id, v.regionId)).limit(1);
    if (!r) throw new AppError("Region not found.", "VALIDATION", { regionId: ["Unknown region"] });
    if (r.countryId !== v.countryId) throw new AppError("This region belongs to another country.", "VALIDATION", { regionId: ["Not in the chosen country"] });
  }
  if (v.cityId) {
    const [c] = await db.select({ regionId: cities.regionId }).from(cities).where(eq(cities.id, v.cityId)).limit(1);
    if (!c) throw new AppError("City not found.", "VALIDATION", { cityId: ["Unknown city"] });
    if (v.regionId && c.regionId !== v.regionId) throw new AppError("This city is not in the chosen region.", "VALIDATION", { cityId: ["Not in the chosen region"] });
    if (!v.regionId) {
      const [r] = await db.select({ countryId: regions.countryId }).from(regions).where(eq(regions.id, c.regionId)).limit(1);
      if (r?.countryId !== v.countryId) throw new AppError("This city is in another country.", "VALIDATION", { cityId: ["Not in the chosen country"] });
    }
  }
}

export async function listDestinationsAdmin(actor: Actor, opts: { q?: string } = {}) {
  requirePermission(actor, "destinations:read");
  const q = opts.q?.trim();
  return db.select({
    id: destinations.id, slug: destinations.slug, name: destinations.name, isPublished: destinations.isPublished, isFeatured: destinations.isFeatured,
    sortOrder: destinations.sortOrder, isSample: destinations.isSample, regionName: regions.name,
    photoCount: sql<number>`(select count(*) from destination_images i where i.destination_id = "destinations"."id")::int`.mapWith(Number),
    activityCount: sql<number>`(select count(*) from activities a where a.destination_id = "destinations"."id")::int`.mapWith(Number),
  }).from(destinations).leftJoin(regions, eq(regions.id, destinations.regionId))
    .where(and(isNull(destinations.deletedAt), q ? or(ilike(destinations.name, `%${escapeLikeText(q)}%`), ilike(destinations.slug, `%${escapeLikeText(q)}%`)) : undefined))
    .orderBy(asc(destinations.sortOrder), asc(destinations.name));
}

export async function getDestinationAdmin(actor: Actor, id: string) {
  requirePermission(actor, "destinations:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).limit(1);
  if (!row) return null;
  const [images, acts] = await Promise.all([
    db.select().from(destinationImages).where(eq(destinationImages.destinationId, id)).orderBy(asc(destinationImages.sortOrder), asc(destinationImages.createdAt)),
    db.select().from(activities).where(eq(activities.destinationId, id)).orderBy(asc(activities.sortOrder), asc(activities.name)),
  ]);
  return { ...row, images, activities: acts };
}

export async function createDestinationAdmin(actor: Actor, raw: unknown) {
  requirePermission(actor, "destinations:write");
  const v = parseInput(destinationShape, raw);
  await assertGeography(v);
  try {
    return await db.transaction(async (tx) => {
      const slug = await slugFor(tx, destinations, destinations.slug, v.slug, v.name);
      const [row] = await tx.insert(destinations).values({ ...v, slug, isSample: false }).returning();
      await writeAudit(tx, actor, { action: "destination.create", entityType: "destination", entityId: row.id, summary: `Created destination "${row.name}"` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw slugTaken();
    throw err;
  }
}

/** Replaces the destination's details with the submitted ones (the form always sends every field). */
export async function updateDestinationAdmin(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(id)) throw notFound("Destination");
  const v = parseInput(destinationShape, raw);
  await assertGeography(v);
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).for("update");
      if (!before) throw notFound("Destination");
      const slug = v.slug ?? before.slug;
      if (slug !== before.slug && before.isPublished) throw new AppError("The URL name of a published destination cannot change. Unpublish it first.", "CONFLICT", { slug: ["Locked while published"] });
      const set = { ...v, slug };
      const [row] = await tx.update(destinations).set(set).where(eq(destinations.id, id)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "destination.update", entityType: "destination", entityId: id, summary: `Updated destination "${row.name}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw slugTaken();
    throw err;
  }
}

export async function setDestinationPublished(actor: Actor, id: string, published: boolean) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(id)) throw notFound("Destination");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(destinations).set({ isPublished: published }).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).returning();
    if (!row) throw notFound("Destination");
    await writeAudit(tx, actor, { action: published ? "destination.publish" : "destination.unpublish", entityType: "destination", entityId: id, summary: `${published ? "Published" : "Unpublished"} "${row.name}"` });
    return row;
  });
}

export async function setDestinationFeatured(actor: Actor, id: string, featured: boolean) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(id)) throw notFound("Destination");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(destinations).set({ isFeatured: featured }).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).returning();
    if (!row) throw notFound("Destination");
    await writeAudit(tx, actor, { action: featured ? "destination.feature" : "destination.unfeature", entityType: "destination", entityId: id, summary: `${featured ? "Featured" : "Unfeatured"} "${row.name}"` });
    return row;
  });
}

/** Soft delete. Refused while upcoming tours or published packages still use the destination, so nothing public breaks. */
export async function deleteDestinationAdmin(actor: Actor, id: string) {
  requirePermission(actor, "destinations:delete");
  if (!isUuid(id)) throw notFound("Destination");
  await db.transaction(async (tx) => {
    const [d] = await tx.select().from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).for("update");
    if (!d) throw notFound("Destination");
    const [{ tours }] = await tx.select({ tours: sql<number>`count(*)::int` }).from(scheduledTours)
      .where(and(eq(scheduledTours.destinationId, id), isNull(scheduledTours.deletedAt), notInArray(scheduledTours.status, ["cancelled", "completed"])));
    if (tours > 0) throw new AppError(`${tours} upcoming tour(s) use this destination. Cancel or move them first.`, "CONFLICT");
    const [{ pkgs }] = await tx.select({ pkgs: sql<number>`count(*)::int` }).from(tourPackageDestinations)
      .innerJoin(tourPackages, eq(tourPackages.id, tourPackageDestinations.packageId))
      .where(and(eq(tourPackageDestinations.destinationId, id), isNull(tourPackages.deletedAt), eq(tourPackages.isPublished, true)));
    if (pkgs > 0) throw new AppError(`${pkgs} published package(s) include this destination. Unpublish or edit them first.`, "CONFLICT");
    await tx.update(destinations).set({ deletedAt: new Date(), isPublished: false, isFeatured: false }).where(eq(destinations.id, id));
    await writeAudit(tx, actor, { action: "destination.delete", entityType: "destination", entityId: id, summary: `Deleted destination "${d.name}"` });
  });
}

/* ------------------------------------------------------------------ gallery */

const imageInput = z.object({ url: z.string().trim().url("Enter a full image link").refine((u) => u.startsWith("https://"), "Image links must start with https://"), altText: optionalText(200), caption: optionalText(300) });

async function assertDestination(id: string) {
  if (!isUuid(id)) throw notFound("Destination");
  const [d] = await db.select({ id: destinations.id }).from(destinations).where(and(eq(destinations.id, id), isNull(destinations.deletedAt))).limit(1);
  if (!d) throw notFound("Destination");
}

export async function addDestinationImage(actor: Actor, destinationId: string, raw: unknown) {
  requirePermission(actor, "destinations:write");
  const input = parseInput(imageInput, raw);
  await assertDestination(destinationId);
  return db.transaction(async (tx) => {
    const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${destinationImages.sortOrder}), -1) + 1`.mapWith(Number) }).from(destinationImages).where(eq(destinationImages.destinationId, destinationId));
    const [img] = await tx.insert(destinationImages).values({ destinationId, ...input, sortOrder: next }).returning();
    await writeAudit(tx, actor, { action: "destination.image.add", entityType: "destination", entityId: destinationId, summary: "Added gallery photo" });
    return img;
  });
}

export async function removeDestinationImage(actor: Actor, destinationId: string, imageId: string) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(destinationId) || !isUuid(imageId)) throw notFound("Photo");
  const res = await db.delete(destinationImages).where(and(eq(destinationImages.id, imageId), eq(destinationImages.destinationId, destinationId))).returning({ id: destinationImages.id });
  if (res.length === 0) throw notFound("Photo");
  await writeAudit(db, actor, { action: "destination.image.remove", entityType: "destination", entityId: destinationId, summary: "Removed gallery photo" });
}

/** `orderedIds` must contain exactly the destination's current photo ids. */
export async function reorderDestinationImages(actor: Actor, destinationId: string, orderedIds: string[]) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(destinationId)) throw notFound("Destination");
  await db.transaction(async (tx) => {
    const current = await tx.select({ id: destinationImages.id }).from(destinationImages).where(eq(destinationImages.destinationId, destinationId)).for("update");
    if ([...current.map((c) => c.id)].sort().join() !== [...orderedIds].sort().join()) throw new AppError("The photo list changed. Reload and try again.", "CONFLICT");
    for (const [i, imgId] of orderedIds.entries()) await tx.update(destinationImages).set({ sortOrder: i }).where(eq(destinationImages.id, imgId));
    await writeAudit(tx, actor, { action: "destination.image.reorder", entityType: "destination", entityId: destinationId, summary: "Reordered gallery photos" });
  });
}

/* ------------------------------------------------------------------ activities */

const activityShape = z.object({
  slug: slugSchema.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(2, "Enter the activity name").max(120),
  description: optionalText(2000),
  isAdventure: flag(false),
  isActive: flag(true),
  sortOrder,
});

export async function saveActivity(actor: Actor, destinationId: string, activityId: string | null, raw: unknown) {
  requirePermission(actor, "destinations:write");
  const v = parseInput(activityShape, raw);
  await assertDestination(destinationId);
  try {
    return await db.transaction(async (tx) => {
      if (!activityId) {
        const slug = await slugFor(tx, activities, activities.slug, v.slug, v.name);
        const [row] = await tx.insert(activities).values({ ...v, slug, destinationId, isSample: false }).returning();
        await writeAudit(tx, actor, { action: "activity.create", entityType: "activity", entityId: row.id, summary: `Added activity "${row.name}"`, changes: { destinationId } });
        return row;
      }
      if (!isUuid(activityId)) throw notFound("Activity");
      const [before] = await tx.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.destinationId, destinationId))).for("update");
      if (!before) throw notFound("Activity");
      const set = { ...v, slug: v.slug ?? before.slug };
      const [row] = await tx.update(activities).set(set).where(eq(activities.id, activityId)).returning();
      const changes = diff(before, set);
      if (Object.keys(changes).length) await writeAudit(tx, actor, { action: "activity.update", entityType: "activity", entityId: activityId, summary: `Updated activity "${row.name}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This URL name is already used.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function setActivityActive(actor: Actor, destinationId: string, activityId: string, active: boolean) {
  requirePermission(actor, "destinations:write");
  if (!isUuid(destinationId) || !isUuid(activityId)) throw notFound("Activity");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(activities).set({ isActive: active }).where(and(eq(activities.id, activityId), eq(activities.destinationId, destinationId))).returning();
    if (!row) throw notFound("Activity");
    await writeAudit(tx, actor, { action: active ? "activity.enable" : "activity.disable", entityType: "activity", entityId: activityId, summary: `${active ? "Enabled" : "Disabled"} activity "${row.name}"` });
    return row;
  });
}

export async function deleteActivity(actor: Actor, destinationId: string, activityId: string) {
  requirePermission(actor, "destinations:delete");
  if (!isUuid(destinationId) || !isUuid(activityId)) throw notFound("Activity");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(activities).where(and(eq(activities.id, activityId), eq(activities.destinationId, destinationId))).returning();
    if (!row) throw notFound("Activity");
    await writeAudit(tx, actor, { action: "activity.delete", entityType: "activity", entityId: activityId, summary: `Deleted activity "${row.name}"` });
  });
}
