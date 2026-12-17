import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { companySettings } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`).nullish().transform((v) => v || null);
const webUrl = (v: string) => { try { return ["http:", "https:"].includes(new URL(v).protocol); } catch { return false; } };
/** Only http(s), so a saved value can never become a javascript: link on the public site. */
const link = text(500).refine((v) => v === null || webUrl(v), "Enter a full address starting with https://");
/** Images may also be a file on this site, such as /images/logo.png. */
const image = text(500).refine((v) => v === null || /^\/(?![\/\\])[^\s\\]*$/.test(v) || (webUrl(v) && v.startsWith("https://")), "Use an https:// address, or a path on this site such as /logo.png");
const phone = text(30).refine((v) => v === null || (/^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, "").length >= 7), "Enter a phone number.");

export const settingsSchema = z.object({
  companyName: z.string().trim().min(2, "Enter the company name.").max(100),
  tagline: text(150), businessDescription: text(600), aboutUs: text(5000),
  logoUrl: image, faviconUrl: image, heroImageUrl: image,
  primaryPhone: phone, secondaryPhone: phone, whatsappNumber: phone,
  businessEmail: text(254).refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address."),
  officeAddress: text(300), city: text(80), country: text(80), workingHours: text(200), googleMapsUrl: link,
  homepageHeadline: text(120), homepageDescription: text(400), footerText: text(500),
  facebookUrl: link, instagramUrl: link, tiktokUrl: link, youtubeUrl: link,
  almostFullThresholdPercent: z.coerce.number("Enter a number.").int().min(1, "From 1 to 100.").max(100, "From 1 to 100."),
  emailNotificationsEnabled: z.boolean().optional(),
  staffNotificationEmail: text(254).refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address."),
  customerEmailConfirmations: z.boolean().optional(),
});

export async function getCompanySettings(actor: Actor) {
  requirePermission(actor, "settings:read");
  const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1));
  return row ?? null;
}

export async function updateCompanySettings(actor: Actor, raw: unknown): Promise<void> {
  requirePermission(actor, "settings:write");
  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[String(i.path[0])] ??= []).push(i.message);
    throw new AppError("Please check the highlighted fields.", "VALIDATION", fields);
  }
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(companySettings).where(eq(companySettings.id, 1)).for("update");
    await tx.insert(companySettings).values({ id: 1, ...parsed.data }).onConflictDoUpdate({ target: companySettings.id, set: parsed.data });
    const changed = Object.entries(parsed.data).filter(([k, v]) => before?.[k as keyof typeof before] !== v).map(([k]) => k);
    await writeAudit(tx, actor, { action: "settings.update", entityType: "company_settings", summary: `Company settings saved (${changed.length} changed)`, changes: { changed } });
  });
}
