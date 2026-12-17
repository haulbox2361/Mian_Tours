import { z } from "zod";

/** Zod pieces shared by the Part 08 admin services. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Not a real date");
export const optionalDate = isoDate.nullish().transform((v) => v ?? null);
export const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const lineList = (maxItems = 60, maxLen = 300) => z.array(z.string().trim().min(1).max(maxLen)).max(maxItems).default([]);
export const httpsUrl = z.string().trim().url().refine((u) => u.startsWith("https://"), "Image links must start with https://");
export const optionalHttpsUrl = z.string().trim().nullish().transform((v) => (v ? v : null)).pipe(httpsUrl.nullable());
export const uuid = z.string().uuid();
export const optionalUuid = z.string().uuid().nullish().transform((v) => v ?? null);
/** Largest amount accepted anywhere: 1,000,000,000.00 in major units. */
export const MAX_MINOR = 100_000_000_000;
export const moneyMinorInput = z.number().int().min(0).max(MAX_MINOR);

export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}
export const isUniqueViolation = (err: unknown) => pgCode(err) === "23505";
export const isForeignKeyViolation = (err: unknown) => pgCode(err) === "23503";

/** Only the fields whose value actually changed, for audit logs. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(after)) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = { from: before[k] ?? null, to: after[k] ?? null };
  return out;
}

/** Ids come from URLs. A malformed one must behave like "not found", never reach PostgreSQL as a type error. */
export const isUuid = (id: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

/** LIKE wildcards typed by staff are searched for literally. */
export const escapeLikeText = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** "Hunza Valley (Upper)" -> "hunza-valley-upper". Falls back to "item" when nothing usable is left. */
export function slugify(input: string): string {
  const s = input.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");
  return s.length >= 2 ? s : "item";
}

/** A slug nobody else uses: the base, then base-2, base-3 ... `taken` are the existing slugs that start with the base. */
export function pickFreeSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let slug = base, n = 2;
  while (used.has(slug)) slug = `${base}-${n++}`;
  return slug;
}
