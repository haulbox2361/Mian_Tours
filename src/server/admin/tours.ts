import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, like, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import {
  cities, currencies, destinations, scheduledTourBookings, scheduledTourImages, scheduledTourItineraryDays, scheduledTours, tourPackages,
} from "@/db/schema";
import { AppError } from "@/lib/errors";
import { inclusiveDays, TOUR_TYPES, todayInPakistan } from "@/lib/tour-status";
import { parseInput, slugSchema } from "@/lib/validation";
import { escapeLikeText, isUuid, pickFreeSlug, slugify } from "./_shared";
import { writeAudit } from "../audit";
import { getSiteSettings } from "../public/settings";
import { consumedSeats, syncTourStatus } from "../seats";
import { requirePermission, type Actor } from "./actor";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Not a real date");
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const list = z.array(z.string().trim().min(1).max(300)).max(60);
const httpsUrl = z.string().trim().url().refine((u) => u.startsWith("https://"), "Image links must start with https://");

const tourShape = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(150),
  summary: text(500),
  description: text(10000),
  destinationId: z.string().uuid(),
  departureCityId: z.string().uuid(),
  departureDate: isoDate,
  returnDate: isoDate,
  tourType: z.enum(TOUR_TYPES),
  pricePerPersonMinor: z.number().int().min(0).max(1_000_000_000_00),
  currencyCode: z.string().length(3).transform((s) => s.toUpperCase()),
  totalSeats: z.number().int().min(1).max(1000),
  meetingPoint: text(300),
  transportationSummary: text(200),
  accommodationSummary: text(200),
  included: list,
  excluded: list,
  bookingTerms: text(5000),
  cancellationPolicy: text(5000),
  coverImageUrl: httpsUrl.nullish().transform((v) => v ?? null),
  seoTitle: text(120),
  seoDescription: text(300),
  packageId: z.string().uuid().nullish().transform((v) => v ?? null),
  isFeatured: z.boolean(),
});

/**
 * The shape has NO defaults on purpose: a Zod default also fires on `.partial()`, so an update that only sent a title
 * used to reset tour type, currency, lists and "featured". Defaults live on the create schema only.
 */
const createDefaults = {
  tourType: z.enum(TOUR_TYPES).default("group"),
  currencyCode: z.string().length(3).transform((s) => s.toUpperCase()).default("PKR"),
  included: list.default([]),
  excluded: list.default([]),
  isFeatured: z.boolean().default(false),
};

const datesOk = (v: { departureDate?: string; returnDate?: string }) => !v.departureDate || !v.returnDate || v.returnDate >= v.departureDate;
const DATE_MSG = { message: "Return date cannot be before departure date", path: ["returnDate"] };
export const createTourInput = tourShape.extend(createDefaults).refine(datesOk, DATE_MSG);
export const updateTourInput = tourShape.partial().refine(datesOk, DATE_MSG);
export type CreateTourInput = z.input<typeof createTourInput>;

async function assertReferences(input: { destinationId?: string; currencyCode?: string; departureCityId?: string; packageId?: string | null }) {
  if (input.departureCityId) {
    const [c] = await db.select({ id: cities.id }).from(cities).where(eq(cities.id, input.departureCityId)).limit(1);
    if (!c) throw new AppError("Departure city not found.", "VALIDATION", { departureCityId: ["Unknown city"] });
  }
  if (input.packageId) {
    const [p] = await db.select({ id: tourPackages.id }).from(tourPackages).where(and(eq(tourPackages.id, input.packageId), isNull(tourPackages.deletedAt))).limit(1);
    if (!p) throw new AppError("Package not found.", "VALIDATION", { packageId: ["Unknown package"] });
  }
  if (input.destinationId) {
    const [d] = await db.select({ id: destinations.id }).from(destinations).where(and(eq(destinations.id, input.destinationId), isNull(destinations.deletedAt))).limit(1);
    if (!d) throw new AppError("Destination not found.", "VALIDATION", { destinationId: ["Unknown destination"] });
  }
  if (input.currencyCode) {
    const [c] = await db.select({ ok: currencies.isActive }).from(currencies).where(eq(currencies.code, input.currencyCode)).limit(1);
    if (!c?.ok) throw new AppError("This currency is not enabled.", "VALIDATION", { currencyCode: ["Currency not enabled"] });
  }
}

function isUnique(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}
function isCapacityError(err: unknown) {
  const e = err as { message?: string; cause?: { message?: string } };
  return (e?.message ?? e?.cause?.message ?? "").includes("capacity_below_confirmed_seats") || (e?.cause?.message ?? "").includes("capacity_below_confirmed_seats");
}

async function getTourOrThrow(id: string) {
  const [t] = await db.select().from(scheduledTours).where(and(eq(scheduledTours.id, id), isNull(scheduledTours.deletedAt))).limit(1);
  if (!t) throw new AppError("Tour not found.", "NOT_FOUND");
  return t;
}

/** A new tour may leave the URL name empty: it is built from the title and departure date. */
async function withSlug(raw: unknown): Promise<unknown> {
  if (!raw || typeof raw !== "object") return raw;
  const r = raw as Record<string, unknown>;
  if (r.slug || typeof r.title !== "string" || typeof r.departureDate !== "string") return raw;
  const base = slugify(`${r.title} ${r.departureDate}`);
  const taken = await db.select({ slug: scheduledTours.slug }).from(scheduledTours).where(like(scheduledTours.slug, `${base}%`));
  return { ...r, slug: pickFreeSlug(base, taken.map((t) => t.slug)) };
}

export async function createTour(actor: Actor, raw: unknown) {
  requirePermission(actor, "tours:write");
  const input = parseInput(createTourInput, await withSlug(raw));
  await assertReferences(input);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.insert(scheduledTours).values({
        ...input, durationDays: inclusiveDays(input.departureDate, input.returnDate),
        status: "draft", isPublished: false, createdBy: actor.id,
      }).returning();
      await writeAudit(tx, actor, { action: "tour.create", entityType: "scheduled_tour", entityId: row.id, summary: `Created tour "${row.title}"` });
      return row;
    });
  } catch (err) {
    if (isUnique(err)) throw new AppError("A tour with this URL name already exists.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updateTour(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "tours:write");
  const patch = parseInput(updateTourInput, raw);
  const existing = await getTourOrThrow(id);
  if (["cancelled", "completed"].includes(existing.status)) throw new AppError("Cancelled or completed tours cannot be edited.", "CONFLICT");
  if (patch.slug && patch.slug !== existing.slug && existing.isPublished) throw new AppError("The URL name of a published tour cannot change. Unpublish it first.", "CONFLICT", { slug: ["Locked while published"] });
  const dep = patch.departureDate ?? existing.departureDate;
  const ret = patch.returnDate ?? existing.returnDate;
  if (ret < dep) throw new AppError("Return date cannot be before departure date", "VALIDATION", { returnDate: ["Return date cannot be before departure date"] });
  await assertReferences(patch);
  const changes = Object.fromEntries(Object.entries(patch).filter(([k, v]) => JSON.stringify((existing as Record<string, unknown>)[k]) !== JSON.stringify(v)));
  if (Object.keys(changes).length === 0) return existing;
  const { almostFullThresholdPercent } = await getSiteSettings();
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from scheduled_tours where id = ${id} for update`);
      const [row] = await tx.update(scheduledTours).set({ ...patch, durationDays: inclusiveDays(dep, ret) }).where(eq(scheduledTours.id, id)).returning();
      await syncTourStatus(tx, id, almostFullThresholdPercent);
      await writeAudit(tx, actor, { action: "tour.update", entityType: "scheduled_tour", entityId: id, summary: `Updated tour "${row.title}"`, changes });
      return row;
    });
  } catch (err) {
    if (isUnique(err)) throw new AppError("A tour with this URL name already exists.", "CONFLICT", { slug: ["Already in use"] });
    if (isCapacityError(err)) {
      const used = await consumedSeats(db, id);
      throw new AppError(`Capacity cannot be lower than the ${used} seat(s) already confirmed.`, "CONFLICT", { totalSeats: [`At least ${used}`] });
    }
    throw err;
  }
}

/** Publish makes the tour visible and opens booking (a draft becomes Booking Open). Unpublish hides it without losing anything. */
export async function setTourPublished(actor: Actor, id: string, published: boolean) {
  requirePermission(actor, "tours:write");
  const t = await getTourOrThrow(id);
  if (published) {
    if (["cancelled", "completed"].includes(t.status)) throw new AppError("Cancelled or completed tours cannot be published.", "CONFLICT");
    if (t.departureDate < todayInPakistan()) throw new AppError("This tour has already departed. Change the dates before publishing.", "VALIDATION", { departureDate: ["Date is in the past"] });
  }
  const { almostFullThresholdPercent } = await getSiteSettings();
  return db.transaction(async (tx) => {
    const [row] = await tx.update(scheduledTours).set({ isPublished: published, ...(published && t.status === "draft" ? { status: "booking_open" } : {}) }).where(eq(scheduledTours.id, id)).returning();
    await syncTourStatus(tx, id, almostFullThresholdPercent);
    await writeAudit(tx, actor, { action: published ? "tour.publish" : "tour.unpublish", entityType: "scheduled_tour", entityId: id, summary: `${published ? "Published" : "Unpublished"} "${row.title}"` });
    return row;
  });
}

export async function setTourFeatured(actor: Actor, id: string, featured: boolean) {
  requirePermission(actor, "tours:write");
  await getTourOrThrow(id);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(scheduledTours).set({ isFeatured: featured }).where(eq(scheduledTours.id, id)).returning();
    await writeAudit(tx, actor, { action: featured ? "tour.feature" : "tour.unfeature", entityType: "scheduled_tour", entityId: id, summary: `${featured ? "Featured" : "Unfeatured"} "${row.title}"` });
    return row;
  });
}

export const MANUAL_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["booking_open", "cancelled"],
  booking_open: ["departure_confirmed", "cancelled", "completed"],
  almost_full: ["departure_confirmed", "cancelled", "completed"],
  fully_booked: ["departure_confirmed", "cancelled", "completed"],
  departure_confirmed: ["booking_open", "cancelled", "completed"],
  cancelled: ["draft"],
  completed: [],
};

/** Manual statuses only. Almost Full / Fully Booked cannot be set by hand: they follow confirmed seats. */
export async function setTourStatus(actor: Actor, id: string, status: "draft" | "booking_open" | "departure_confirmed" | "cancelled" | "completed") {
  requirePermission(actor, "tours:write");
  const t = await getTourOrThrow(id);
  if (!MANUAL_TRANSITIONS[t.status]?.includes(status)) throw new AppError(`A tour that is "${t.status.replace(/_/g, " ")}" cannot be changed to "${status.replace(/_/g, " ")}".`, "CONFLICT");
  const { almostFullThresholdPercent } = await getSiteSettings();
  return db.transaction(async (tx) => {
    const patch: Partial<typeof scheduledTours.$inferInsert> = { status };
    if (status === "cancelled" || status === "draft") patch.isPublished = false;
    const [row] = await tx.update(scheduledTours).set(patch).where(eq(scheduledTours.id, id)).returning();
    await syncTourStatus(tx, id, almostFullThresholdPercent);
    await writeAudit(tx, actor, { action: "tour.status", entityType: "scheduled_tour", entityId: id, summary: `Status ${t.status} -> ${status} for "${row.title}"`, changes: { from: t.status, to: status } });
    return row;
  });
}

/** Copies a tour (details, itinerary, photos) as an unpublished draft with new dates. Bookings are never copied. */
export async function duplicateTour(actor: Actor, id: string, opts: { departureDate: string; title?: string }) {
  requirePermission(actor, "tours:write");
  const departureDate = parseInput(isoDate, opts.departureDate);
  const src = await getTourOrThrow(id);
  const shiftDays = inclusiveDays(src.departureDate, departureDate) - 1;
  const returnDate = new Date(Date.parse(`${src.returnDate}T00:00:00Z`) + shiftDays * 86_400_000).toISOString().slice(0, 10);

  return db.transaction(async (tx) => {
    const base = `${src.slug.replace(/-\d{4}-\d{2}-\d{2}(-\d+)?$/, "")}-${departureDate}`;
    const taken = await tx.select({ slug: scheduledTours.slug }).from(scheduledTours).where(like(scheduledTours.slug, `${base}%`));
    const used = new Set(taken.map((r) => r.slug));
    let slug = base, n = 2;
    while (used.has(slug)) slug = `${base}-${n++}`;

    const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, ...rest } = src;
    void _id; void _c; void _u; void _d;
    const [copy] = await tx.insert(scheduledTours).values({
      ...rest, slug, title: opts.title?.trim() || src.title, departureDate, returnDate,
      status: "draft", isPublished: false, isFeatured: false, isSample: false, createdBy: actor.id,
    }).returning();
    const days = await tx.select().from(scheduledTourItineraryDays).where(eq(scheduledTourItineraryDays.scheduledTourId, id));
    if (days.length) await tx.insert(scheduledTourItineraryDays).values(days.map((d) => ({ scheduledTourId: copy.id, dayNumber: d.dayNumber, title: d.title, description: d.description })));
    const imgs = await tx.select().from(scheduledTourImages).where(eq(scheduledTourImages.scheduledTourId, id));
    if (imgs.length) await tx.insert(scheduledTourImages).values(imgs.map((i) => ({ scheduledTourId: copy.id, url: i.url, altText: i.altText, sortOrder: i.sortOrder })));
    await writeAudit(tx, actor, { action: "tour.duplicate", entityType: "scheduled_tour", entityId: copy.id, summary: `Duplicated "${src.title}" to ${departureDate}`, changes: { sourceId: id } });
    return copy;
  });
}

/** Soft delete. Refused when any booking exists: cancel the tour instead so history stays intact. */
export async function deleteTour(actor: Actor, id: string) {
  requirePermission(actor, "tours:delete");
  const t = await getTourOrThrow(id);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(scheduledTourBookings).where(eq(scheduledTourBookings.scheduledTourId, id));
  if (n > 0) throw new AppError("This tour has bookings. Cancel it instead of deleting so the history is kept.", "CONFLICT");
  await db.transaction(async (tx) => {
    await tx.update(scheduledTours).set({ deletedAt: new Date(), isPublished: false }).where(eq(scheduledTours.id, id));
    await writeAudit(tx, actor, { action: "tour.delete", entityType: "scheduled_tour", entityId: id, summary: `Deleted "${t.title}"` });
  });
}

const itineraryInput = z.array(z.object({
  dayNumber: z.number().int().min(1).max(60),
  title: z.string().trim().min(1).max(150),
  description: text(2000),
})).max(60);

/** Replaces the whole itinerary. Days must be numbered 1..n without gaps and fit within the tour's duration. */
export async function replaceItinerary(actor: Actor, id: string, raw: unknown) {
  requirePermission(actor, "tours:write");
  const days = parseInput(itineraryInput, raw).sort((a, b) => a.dayNumber - b.dayNumber);
  const t = await getTourOrThrow(id);
  days.forEach((d, i) => { if (d.dayNumber !== i + 1) throw new AppError("Itinerary days must be numbered 1, 2, 3 without gaps or repeats.", "VALIDATION", { itinerary: ["Day numbers must be consecutive"] }); });
  if (days.length > t.durationDays) throw new AppError(`This tour lasts ${t.durationDays} day(s); the itinerary has ${days.length}.`, "VALIDATION", { itinerary: ["Too many days"] });
  await db.transaction(async (tx) => {
    await tx.delete(scheduledTourItineraryDays).where(eq(scheduledTourItineraryDays.scheduledTourId, id));
    if (days.length) await tx.insert(scheduledTourItineraryDays).values(days.map((d) => ({ scheduledTourId: id, ...d })));
    await writeAudit(tx, actor, { action: "tour.itinerary", entityType: "scheduled_tour", entityId: id, summary: `Itinerary set to ${days.length} day(s)` });
  });
  return days;
}

export async function addTourImage(actor: Actor, id: string, raw: { url: string; altText?: string | null }) {
  requirePermission(actor, "tours:write");
  const input = parseInput(z.object({ url: httpsUrl, altText: text(200) }), raw);
  await getTourOrThrow(id);
  return db.transaction(async (tx) => {
    const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${scheduledTourImages.sortOrder}), -1) + 1`.mapWith(Number) }).from(scheduledTourImages).where(eq(scheduledTourImages.scheduledTourId, id));
    const [img] = await tx.insert(scheduledTourImages).values({ scheduledTourId: id, url: input.url, altText: input.altText, sortOrder: next }).returning();
    await writeAudit(tx, actor, { action: "tour.image.add", entityType: "scheduled_tour", entityId: id, summary: "Added photo" });
    return img;
  });
}

export async function removeTourImage(actor: Actor, tourId: string, imageId: string) {
  requirePermission(actor, "tours:write");
  const res = await db.delete(scheduledTourImages).where(and(eq(scheduledTourImages.id, imageId), eq(scheduledTourImages.scheduledTourId, tourId))).returning({ id: scheduledTourImages.id });
  if (res.length === 0) throw new AppError("Photo not found.", "NOT_FOUND");
  await writeAudit(db, actor, { action: "tour.image.remove", entityType: "scheduled_tour", entityId: tourId, summary: "Removed photo" });
}

/** `orderedIds` must contain exactly the tour's current image ids. */
export async function reorderTourImages(actor: Actor, tourId: string, orderedIds: string[]) {
  requirePermission(actor, "tours:write");
  const current = await db.select({ id: scheduledTourImages.id }).from(scheduledTourImages).where(eq(scheduledTourImages.scheduledTourId, tourId));
  const a = [...current.map((c) => c.id)].sort().join(), b = [...orderedIds].sort().join();
  if (a !== b) throw new AppError("The photo list changed. Reload and try again.", "CONFLICT");
  await db.transaction(async (tx) => {
    for (const [i, imgId] of orderedIds.entries()) await tx.update(scheduledTourImages).set({ sortOrder: i }).where(eq(scheduledTourImages.id, imgId));
    await writeAudit(tx, actor, { action: "tour.image.reorder", entityType: "scheduled_tour", entityId: tourId, summary: "Reordered photos" });
  });
}

/** Admin list with live seat figures and booking counts per status. */
export async function listToursAdmin(actor: Actor, opts: { statuses?: string[]; q?: string } = {}) {
  requirePermission(actor, "tours:read");
  const rows = await db
    .select({
      tour: scheduledTours,
      consumed: sql<number>`coalesce((select sum(b.seats) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id and b.status in ('confirmed','completed')),0)`.mapWith(Number),
      pending: sql<number>`(select count(*) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id and b.status in ('pending','contacted'))::int`.mapWith(Number),
    })
    .from(scheduledTours)
    .where(and(isNull(scheduledTours.deletedAt), opts.statuses?.length ? inArray(scheduledTours.status, opts.statuses) : undefined, opts.q?.trim() ? ilike(scheduledTours.title, `%${escapeLikeText(opts.q.trim())}%`) : undefined))
    .orderBy(desc(scheduledTours.departureDate), asc(scheduledTours.title));
  return rows.map((r) => ({ ...r.tour, consumedSeats: r.consumed, remainingSeats: Math.max(0, r.tour.totalSeats - r.consumed), openRequests: r.pending }));
}


/** One tour with its itinerary, photos and live seat figures, for the edit screen. Null when the id is unknown. */
export async function getTourAdmin(actor: Actor, id: string) {
  requirePermission(actor, "tours:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select({
    tour: scheduledTours,
    consumed: sql<number>`coalesce((select sum(b.seats) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id and b.status in ('confirmed','completed')),0)`.mapWith(Number),
    openRequests: sql<number>`(select count(*) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id and b.status in ('pending','contacted'))::int`.mapWith(Number),
    bookingCount: sql<number>`(select count(*) from scheduled_tour_bookings b where b.scheduled_tour_id = scheduled_tours.id)::int`.mapWith(Number),
  }).from(scheduledTours).where(and(eq(scheduledTours.id, id), isNull(scheduledTours.deletedAt))).limit(1);
  if (!row) return null;
  const [days, images] = await Promise.all([
    db.select().from(scheduledTourItineraryDays).where(eq(scheduledTourItineraryDays.scheduledTourId, id)).orderBy(asc(scheduledTourItineraryDays.dayNumber)),
    db.select().from(scheduledTourImages).where(eq(scheduledTourImages.scheduledTourId, id)).orderBy(asc(scheduledTourImages.sortOrder)),
  ]);
  return { ...row.tour, consumedSeats: row.consumed, remainingSeats: Math.max(0, row.tour.totalSeats - row.consumed), openRequests: row.openRequests, bookingCount: row.bookingCount, itinerary: days, images };
}

/** Packages a tour can be based on (for the form's dropdown). */
export async function listPackageOptions(actor: Actor) {
  requirePermission(actor, "tours:read");
  return db.select({ id: tourPackages.id, title: tourPackages.title }).from(tourPackages).where(isNull(tourPackages.deletedAt)).orderBy(asc(tourPackages.title));
}
