import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { faqs, testimonials, websiteContent } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { CONTENT_BLOCKS, isContentKey } from "@/lib/content-blocks";
import { parseInput } from "@/lib/validation";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { isUuid, lineList, optionalText } from "./_shared";

/** Website text the owner manages: fixed pages and homepage blocks, FAQs and testimonials. Saving makes a record real (no longer "sample"). */
const notFound = (what: string) => new AppError(`${what} not found.`, "NOT_FOUND");
const sortOrder = z.number().int().min(-1000).max(1000).nullish().transform((v) => v ?? 0);
const published = z.boolean().nullish().transform((v) => v ?? false);

export async function listContentBlocksAdmin(actor: Actor) {
  requirePermission(actor, "content:read");
  const rows = await db.select().from(websiteContent);
  return Object.entries(CONTENT_BLOCKS).map(([key, def]) => ({ key, ...def, row: rows.find((r) => r.key === key) ?? null }));
}

export async function getContentBlockAdmin(actor: Actor, key: string) {
  requirePermission(actor, "content:read");
  if (!isContentKey(key)) return null;
  const [row] = await db.select().from(websiteContent).where(eq(websiteContent.key, key)).limit(1);
  return { key, def: CONTENT_BLOCKS[key], row: row ?? null };
}

const blockShape = z.object({ title: optionalText(160), body: optionalText(30000), lines: lineList(12, 600), isPublished: published });

export async function saveContentBlock(actor: Actor, key: string, raw: unknown) {
  requirePermission(actor, "content:write");
  if (!isContentKey(key)) throw notFound("Page");
  const v = parseInput(blockShape, raw);
  const { kind, label } = CONTENT_BLOCKS[key];
  let body: string | null = null;
  let data: Record<string, unknown> = {};
  if (kind === "page") {
    body = v.body;
    if (v.isPublished && !body) throw new AppError("Add the text before publishing.", "VALIDATION", { body: ["Required to publish"] });
  } else {
    const items = v.lines.map((line) => {
      const [title, ...rest] = line.split("|");
      return { title: title.trim(), text: rest.join("|").trim() };
    });
    if (items.some((i) => !i.title || !i.text)) throw new AppError("Each line needs a heading, then |, then the text.", "VALIDATION", { lines: ["Use: Heading | Text"] });
    if (v.isPublished && !items.length) throw new AppError("Add at least one line before publishing.", "VALIDATION", { lines: ["Required to publish"] });
    data = { [kind]: items };
  }
  const set = { title: v.title ?? label, body, data, isPublished: v.isPublished, isSample: false };
  await db.transaction(async (tx) => {
    await tx.insert(websiteContent).values({ key, ...set }).onConflictDoUpdate({ target: websiteContent.key, set });
    await writeAudit(tx, actor, { action: "content.update", entityType: "website_content", entityId: key, summary: `${set.isPublished ? "Saved and published" : "Saved (hidden)"} "${label}"` });
  });
}

const faqShape = z.object({
  question: z.string().trim().min(5, "Enter the question").max(300),
  answer: z.string().trim().min(2, "Enter the answer").max(3000),
  sortOrder, isPublished: published,
});
const testimonialShape = z.object({
  customerName: z.string().trim().min(2, "Enter the customer's name").max(120),
  location: optionalText(120), tourName: optionalText(160),
  body: z.string().trim().min(5, "Enter what the customer said").max(1500),
  rating: z.number().int().min(1, "1 to 5").max(5, "1 to 5"),
  sortOrder, isPublished: published,
  isFeatured: published,
});

export async function listFaqsAdmin(actor: Actor) {
  requirePermission(actor, "content:read");
  return db.select().from(faqs).orderBy(asc(faqs.sortOrder), asc(faqs.createdAt));
}
export async function listTestimonialsAdmin(actor: Actor) {
  requirePermission(actor, "content:read");
  return db.select().from(testimonials).orderBy(asc(testimonials.sortOrder), desc(testimonials.createdAt));
}

/** id null creates. Returns the record id. */
export async function saveFaq(actor: Actor, id: string | null, raw: unknown): Promise<string> {
  requirePermission(actor, "content:write");
  const v = parseInput(faqShape, raw);
  if (id !== null && !isUuid(id)) throw notFound("Question");
  return db.transaction(async (tx) => {
    const set = { ...v, isSample: false };
    const [row] = id ? await tx.update(faqs).set(set).where(eq(faqs.id, id)).returning() : await tx.insert(faqs).values(set).returning();
    if (!row) throw notFound("Question");
    await writeAudit(tx, actor, { action: id ? "faq.update" : "faq.create", entityType: "faq", entityId: row.id, summary: `${id ? "Updated" : "Added"} FAQ "${row.question}"` });
    return row.id;
  });
}
export async function saveTestimonial(actor: Actor, id: string | null, raw: unknown): Promise<string> {
  requirePermission(actor, "content:write");
  const v = parseInput(testimonialShape, raw);
  if (id !== null && !isUuid(id)) throw notFound("Testimonial");
  return db.transaction(async (tx) => {
    const set = { ...v, isSample: false };
    const [row] = id ? await tx.update(testimonials).set(set).where(eq(testimonials.id, id)).returning() : await tx.insert(testimonials).values(set).returning();
    if (!row) throw notFound("Testimonial");
    await writeAudit(tx, actor, { action: id ? "testimonial.update" : "testimonial.create", entityType: "testimonial", entityId: row.id, summary: `${id ? "Updated" : "Added"} testimonial from "${row.customerName}"` });
    return row.id;
  });
}

export async function deleteFaq(actor: Actor, id: string) {
  requirePermission(actor, "content:write");
  if (!isUuid(id)) throw notFound("Question");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(faqs).where(eq(faqs.id, id)).returning();
    if (!row) throw notFound("Question");
    await writeAudit(tx, actor, { action: "faq.delete", entityType: "faq", entityId: id, summary: `Deleted FAQ "${row.question}"` });
  });
}
export async function deleteTestimonial(actor: Actor, id: string) {
  requirePermission(actor, "content:write");
  if (!isUuid(id)) throw notFound("Testimonial");
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(testimonials).where(eq(testimonials.id, id)).returning();
    if (!row) throw notFound("Testimonial");
    await writeAudit(tx, actor, { action: "testimonial.delete", entityType: "testimonial", entityId: id, summary: `Deleted testimonial from "${row.customerName}"` });
  });
}
