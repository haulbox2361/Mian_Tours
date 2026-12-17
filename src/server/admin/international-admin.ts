import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { countries, featureFlags } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { isUniqueViolation, isUuid } from "./_shared";

const HOME = "PK";
const FLAG = "international_enabled";

export async function getInternationalEnabled(actor: Actor): Promise<boolean> {
  requirePermission(actor, "settings:read");
  const [row] = await db.select({ enabled: featureFlags.enabled }).from(featureFlags).where(eq(featureFlags.key, FLAG));
  return row?.enabled ?? false;
}

export async function setInternationalEnabled(actor: Actor, enabled: boolean): Promise<void> {
  requirePermission(actor, "settings:write");
  await db.transaction(async (tx) => {
    await tx.insert(featureFlags).values({ key: FLAG, enabled }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled } });
    await writeAudit(tx, actor, { action: "settings.international", entityType: "company_settings", summary: `International travel switched ${enabled ? "on" : "off"}` });
  });
}

export async function listCountries(actor: Actor) {
  requirePermission(actor, "settings:read");
  return db.select().from(countries).orderBy(asc(countries.isInternational), asc(countries.name));
}

export async function getCountry(actor: Actor, id: string) {
  requirePermission(actor, "settings:read");
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(countries).where(eq(countries.id, id));
  return row ?? null;
}

const countryInput = z.object({
  name: z.string().trim().min(2, "Enter the country name.").max(80),
  isoCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Two letters, e.g. TR or AE."),
  isEnabled: z.coerce.boolean(),
});

/** Adds or edits a country. Whether it is "international" follows from its code, so it cannot be set wrongly. */
export async function saveCountry(actor: Actor, id: string | null, raw: unknown): Promise<{ id: string }> {
  requirePermission(actor, "settings:write");
  const parsed = countryInput.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[String(i.path[0])] ??= []).push(i.message);
    throw new AppError("Please check the highlighted fields.", "VALIDATION", fields);
  }
  const v = parsed.data;
  try {
    return await db.transaction(async (tx) => {
      let before: typeof countries.$inferSelect | undefined;
      if (id) {
        [before] = isUuid(id) ? await tx.select().from(countries).where(eq(countries.id, id)).for("update") : [];
        if (!before) throw new AppError("Country not found.", "NOT_FOUND");
      }
      if (before?.isoCode === HOME && (v.isoCode !== HOME || !v.isEnabled)) throw new AppError("Pakistan is the home country: it stays enabled with the code PK.", "CONFLICT");
      const values = { ...v, isInternational: v.isoCode !== HOME };
      const [row] = id
        ? await tx.update(countries).set(values).where(eq(countries.id, id)).returning({ id: countries.id })
        : await tx.insert(countries).values(values).returning({ id: countries.id });
      await writeAudit(tx, actor, { action: id ? "country.update" : "country.create", entityType: "country", entityId: row.id, summary: `${v.name} (${v.isoCode}), ${v.isEnabled ? "enabled" : "disabled"}` });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("A country with this code already exists.", "CONFLICT", { isoCode: ["Already in use."] });
    throw err;
  }
}
