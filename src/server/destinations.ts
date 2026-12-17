import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { countries, destinations } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { parseInput, slugSchema } from "@/lib/validation";

export const destinationInput = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2).max(120),
  countryId: z.string().uuid(),
  regionId: z.string().uuid().nullish(),
  cityId: z.string().uuid().nullish(),
  summary: z.string().trim().max(500).nullish(),
  description: z.string().trim().max(10000).nullish(),
  bestSeason: z.string().trim().max(200).nullish(),
  travelInfo: z.string().trim().max(5000).nullish(),
  attractions: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  isPublished: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type DestinationInput = z.infer<typeof destinationInput>;

/** NOTE: these are data-access functions. Callers (admin actions, Part 08) must authorise first. */
export async function listDestinations(opts: { publishedOnly?: boolean } = {}) {
  const where = opts.publishedOnly
    ? and(isNull(destinations.deletedAt), eq(destinations.isPublished, true))
    : isNull(destinations.deletedAt);
  return db.select().from(destinations).where(where).orderBy(asc(destinations.sortOrder), asc(destinations.name));
}

export async function getDestinationBySlug(slug: string) {
  const [row] = await db
    .select()
    .from(destinations)
    .where(and(eq(destinations.slug, slug), isNull(destinations.deletedAt)))
    .limit(1);
  return row ?? null;
}

export async function createDestination(raw: unknown) {
  const input = parseInput(destinationInput, raw);
  const [country] = await db.select({ id: countries.id }).from(countries).where(eq(countries.id, input.countryId)).limit(1);
  if (!country) throw new AppError("Selected country does not exist.", "VALIDATION", { countryId: ["Unknown country"] });
  try {
    const [row] = await db.insert(destinations).values(input).returning();
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("A destination with this slug already exists.", "CONFLICT", { slug: ["Already in use"] });
    throw err;
  }
}

export async function updateDestination(id: string, raw: unknown) {
  const input = parseInput(destinationInput.partial(), raw);
  const [row] = await db
    .update(destinations)
    .set(input)
    .where(and(eq(destinations.id, id), isNull(destinations.deletedAt)))
    .returning();
  if (!row) throw new AppError("Destination not found.", "NOT_FOUND");
  return row;
}

/** Soft delete: historical bookings keep referencing the row. */
export async function deleteDestination(id: string) {
  const [row] = await db
    .update(destinations)
    .set({ deletedAt: new Date(), isPublished: false })
    .where(and(eq(destinations.id, id), isNull(destinations.deletedAt)))
    .returning({ id: destinations.id });
  if (!row) throw new AppError("Destination not found.", "NOT_FOUND");
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}
