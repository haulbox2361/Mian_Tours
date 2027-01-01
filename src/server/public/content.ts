import { shortCache } from "./_cache";
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { faqs, testimonials, websiteContent } from "@/db/schema";
import { showSampleData } from "./settings";

export type ContentItem = { title: string; text: string };

export async function getContentBlock(key: string) {
  "use cache";
  shortCache();
  const show = await showSampleData();
  const [row] = await db
    .select()
    .from(websiteContent)
    .where(and(eq(websiteContent.key, key), eq(websiteContent.isPublished, true), show ? undefined : eq(websiteContent.isSample, false)))
    .limit(1);
  if (!row) return null;
  const data = row.data ?? {};
  const items = Array.isArray(data.items) ? (data.items as ContentItem[]).filter((i) => i?.title && i?.text) : [];
  const steps = Array.isArray(data.steps) ? (data.steps as ContentItem[]).filter((i) => i?.title && i?.text) : [];
  return { key: row.key, title: row.title, body: row.body, items, steps };
}

export async function listPublicFaqs(limit = 12) {
  "use cache";
  shortCache();
  const show = await showSampleData();
  return db
    .select()
    .from(faqs)
    .where(and(eq(faqs.isPublished, true), show ? undefined : eq(faqs.isSample, false)))
    .orderBy(asc(faqs.sortOrder), asc(faqs.createdAt))
    .limit(limit);
}

export async function listPublicTestimonials(limit = 6) {
  "use cache";
  shortCache();
  const show = await showSampleData();
  return db
    .select()
    .from(testimonials)
    .where(and(eq(testimonials.isPublished, true), show ? undefined : eq(testimonials.isSample, false)))
    .orderBy(desc(testimonials.isFeatured), asc(testimonials.sortOrder), desc(testimonials.createdAt))
    .limit(limit);
}

export const LEGAL_PAGES: Record<string, string> = {
  "privacy-policy": "Privacy Policy",
  terms: "Terms and Conditions",
  "cancellation-policy": "Cancellation Policy",
};

/** Which legal pages actually have published content (so the footer never links to empty pages). */
export async function listPublishedLegalPages() {
  "use cache";
  shortCache();
  const out: { slug: string; label: string }[] = [];
  for (const [slug, label] of Object.entries(LEGAL_PAGES)) {
    const block = await getContentBlock(slug);
    if (block?.body) out.push({ slug, label });
  }
  return out;
}
