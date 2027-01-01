import { shortCache } from "./_cache";
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { companySettings, featureFlags } from "@/db/schema";
import { memo } from "./_memo";

export type SiteSettings = typeof companySettings.$inferSelect;

export const getSiteSettings = memo(async (): Promise<SiteSettings> => {
  "use cache";
  shortCache();
  const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (row) return row;
  // Settings row is created by the seed; fall back to schema defaults so the site still renders.
  return { id: 1, companyName: "Mian Tours & Travels", defaultCurrency: "PKR", almostFullThresholdPercent: 85 } as SiteSettings;
});

export const getFlags = memo(async (): Promise<Record<string, boolean>> => {
  "use cache";
  shortCache();
  const rows = await db.select().from(featureFlags);
  return Object.fromEntries(rows.map((r) => [r.key, r.enabled]));
});

/** Seeded development records are hidden on the public site as soon as this flag is switched off. */
export const showSampleData = memo(async (): Promise<boolean> => {
  const flags = await getFlags();
  return flags.show_sample_data ?? false;
});
