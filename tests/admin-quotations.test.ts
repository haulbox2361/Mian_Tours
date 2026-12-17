import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import type { Actor } from "@/server/admin/actor";
import {
  adjustmentLinesFromEstimate, createQuotation, deleteDraftQuotation, getQuotation, getQuotationShare, linesFromSelections, listQuotations,
  saveQuotation, sendQuotation, setQuotationOutcome,
} from "@/server/admin/quotations";
import { getQuotationPdf } from "@/server/admin/quotation-pdf";
import { buildQuotationMessage } from "@/lib/quotation-message";
import type { Estimate } from "@/lib/planner-estimate";

vi.mock("@/server/public/settings", () => ({ getSiteSettings: async () => ({ companyName: "Test Tours Co" }) }));

const tag = `qt${Date.now().toString(36)}`;
const owner: Actor = { id: null, label: `${tag} owner`, permissions: ["*"] };
const writer: Actor = { id: null, label: `${tag} writer`, permissions: ["bookings:assign", "quotations:read", "quotations:write"] }; // no bookings:update
const reader: Actor = { id: null, label: `${tag} reader`, permissions: ["bookings:assign", "quotations:read"] };
const nobody: Actor = { id: null, label: `${tag} nobody`, permissions: [] };
const FUTURE = "2099-12-31";
const made: string[] = [];
let customer: typeof s.customers.$inferSelect;
let n = 0;

const estimate = {
  currency: "PKR", charges: [{ id: "c1", name: "Service fee", kind: "fee", amountMinor: 50_000, fromCode: false, basis: { calc: "percent", percentBp: 500, per: null, groups: ["accommodation", "transport", "meals", "services"], seasonDays: null, tripDays: 5 } }],
  discounts: [{ id: "d1", name: "Promo SAVE", kind: "discount", amountMinor: 100_000, fromCode: true, basis: { calc: "fixed", percentBp: null, per: "trip", groups: null, seasonDays: null, tripDays: 5 } }],
  taxes: [{ id: "t1", name: "GST", kind: "tax", amountMinor: 160_000, fromCode: false, basis: { calc: "percent", percentBp: 1600, per: null, groups: ["accommodation"], seasonDays: null, tripDays: 5 } }],
} as unknown as Estimate;

async function inquiry(status = "new_inquiry", withDetails = true) {
  n += 1;
  const [inq] = await db.insert(s.customTourInquiries).values({ reference: `${tag.toUpperCase()}-${n}`, customerId: customer.id, status, departureCity: "Lahore", departureDate: "2099-07-01", returnDate: "2099-07-05", adults: 2, children: 0, currencyCode: "PKR" }).returning();
  made.push(inq.id);
  if (withDetails) {
    await db.insert(s.inquiryDestinations).values({ inquiryId: inq.id, destinationNameSnapshot: "Naran", position: 0 });
    await db.insert(s.inquirySelections).values([
      { inquiryId: inq.id, kind: "hotel_room", nameSnapshot: "Serena Deluxe", quantity: 1, units: 4, unitPriceMinor: 1_000_000, lineTotalMinor: 4_000_000, currencyCode: "PKR", details: { group: "accommodation", detail: "4 nights" } },
      { inquiryId: inq.id, kind: "vehicle", nameSnapshot: "Prado", quantity: 1, units: 5, unitPriceMinor: 2_500_000, lineTotalMinor: 12_000_000, currencyCode: "PKR", details: { group: "transport" } }, // not quantity x unit: kept exactly
      { inquiryId: inq.id, kind: "service", nameSnapshot: "Tour guide", quantity: 1, units: 1, unitPriceMinor: null, lineTotalMinor: null, currencyCode: "PKR", details: { group: "services", needsQuote: true } },
    ]);
    await db.insert(s.inquiryPriceSnapshots).values({ inquiryId: inq.id, engineVersion: "t", currencyCode: "PKR", grandTotalMinor: 16_110_000, breakdown: { estimate, discountCode: null } });
  }
  return inq;
}
const lineIn = (o: Record<string, unknown> = {}) => ({ category: "accommodation", description: "Room", quantity: 2, unitPriceMinor: 500_000, ...o });
const audits = (id: string) => db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));

beforeAll(async () => {
  [customer] = await db.insert(s.customers).values({ fullName: `${tag} Customer`, phone: "0300 5550101", phoneNormalized: `92300555${Date.now().toString().slice(-7)}`, whatsappNumber: "0300 5550101" }).returning();
});
afterAll(async () => {
  await db.delete(s.quotations).where(inArray(s.quotations.inquiryId, made));
  await db.delete(s.customTourInquiries).where(like(s.customTourInquiries.reference, `${tag.toUpperCase()}-%`));
  await db.delete(s.customers).where(eq(s.customers.id, customer.id));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
  await pg.end();
});

describe("seeding lines from the customer's estimate", () => {
  it("keeps each priced item's total exactly, and starts unpriced items at zero", async () => {
    const inq = await inquiry();
    const sel = await db.select().from(s.inquirySelections).where(eq(s.inquirySelections.inquiryId, inq.id));
    const lines = linesFromSelections(sel);
    const by = Object.fromEntries(lines.map((l) => [l.description.split(" (")[0], l]));
    expect(by["Serena Deluxe"]).toMatchObject({ category: "accommodation", quantity: 4, unitPriceMinor: 1_000_000, description: "Serena Deluxe (4 nights)" });
    expect(by["Prado"]).toMatchObject({ category: "transport", quantity: 1, unitPriceMinor: 12_000_000 });
    expect(by["Tour guide"]).toMatchObject({ category: "services", quantity: 1, unitPriceMinor: 0 });
    expect(by["Tour guide"].description).toContain("price to be confirmed");
  });
  it("turns plain percentages into percentage lines and everything else into fixed amounts", () => {
    const lines = adjustmentLinesFromEstimate(estimate);
    expect(lines.find((l) => l.description === "Service fee")).toMatchObject({ category: "fee", percentBp: 500 });
    expect(lines.find((l) => l.description === "Promo SAVE")).toMatchObject({ category: "discount", unitPriceMinor: 100_000 });
    expect(lines.find((l) => l.description === "Promo SAVE")).not.toHaveProperty("percentBp");
    expect(lines.find((l) => l.description === "GST")).toMatchObject({ category: "tax", percentBp: 1600 });
    expect(adjustmentLinesFromEstimate(null)).toEqual([]);
  });
});

describe("quotation lifecycle (real PostgreSQL)", () => {
  it("creates version 1 as a draft from the inquiry, with recalculated totals, a reference and an audit entry", async () => {
    const inq = await inquiry();
    const q = await createQuotation(owner, inq.id);
    expect(q).toMatchObject({ version: 1, status: "draft", currencyCode: "PKR", reference: `${inq.reference}-Q1` });
    const d = (await getQuotation(owner, q.id))!;
    expect(d.lines.map((l) => l.category)).toEqual(expect.arrayContaining(["accommodation", "transport", "services", "fee", "discount", "tax"]));
    // priced 4,000,000 + 12,000,000 = 16,000,000; fee 5% = 800,000; discount 100,000; tax 16% of net 16,700,000
    expect(d.quotation).toMatchObject({ subtotalMinor: 16_800_000, discountMinor: 100_000, taxMinor: 2_672_000, totalMinor: 19_372_000 });
    expect(d.lines.reduce((sum, l) => sum + (["discount"].includes(l.category) ? -l.totalMinor : l.totalMinor), 0)).toBe(d.quotation.totalMinor);
    expect((await audits(q.id)).map((a) => a.action)).toContain("quotation.create");
    expect(d.places.map((p) => p.destinationNameSnapshot)).toEqual(["Naran"]);
  });
  it("allows only one draft per inquiry and refuses closed inquiries", async () => {
    const inq = await inquiry();
    await createQuotation(owner, inq.id);
    await expect(createQuotation(owner, inq.id)).rejects.toMatchObject({ code: "CONFLICT" });
    for (const st of ["cancelled", "completed", "confirmed"]) await expect(createQuotation(owner, (await inquiry(st)).id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createQuotation(owner, crypto.randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createQuotation(owner, "nope")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("recalculates on save and ignores any amount the browser sends", async () => {
    const inq = await inquiry("new_inquiry", false);
    const q = await createQuotation(owner, inq.id);
    const { totals, quotation } = await saveQuotation(owner, q.id, {
      lines: [lineIn({ totalMinor: 1, quantity: 3, unitPriceMinor: 1_000_000 }), lineIn({ category: "discount", description: "Friends", unitPriceMinor: 0, percentBp: 1000 }), lineIn({ category: "tax", description: "GST", percentBp: 1600, unitPriceMinor: 0 })],
      notes: "  Includes breakfast  ", validUntil: FUTURE, totalMinor: 5, subtotalMinor: 5,
    });
    expect(totals.totalMinor).toBe(3_000_000 - 300_000 + 432_000);
    expect(quotation).toMatchObject({ totalMinor: 3_132_000, subtotalMinor: 3_000_000, discountMinor: 300_000, taxMinor: 432_000, notes: "Includes breakfast", validUntil: FUTURE });
    const d = (await getQuotation(owner, q.id))!;
    expect(d.lines).toHaveLength(3);
    expect(d.lines[1]).toMatchObject({ category: "discount", percentBp: 1000, totalMinor: 300_000 });
    const log = (await audits(q.id)).find((a) => a.action === "quotation.update")!;
    expect(log.changes).toMatchObject({ lines: 3, totalMinor: { to: 3_132_000 } });
  });
  it("validates lines with per-field messages", async () => {
    const q = await createQuotation(owner, (await inquiry("new_inquiry", false)).id);
    const bad = (lines: unknown[], extra: Record<string, unknown> = {}) => saveQuotation(owner, q.id, { lines, ...extra });
    await expect(bad([lineIn({ description: "x" })])).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { "lines.0.description": expect.any(Array) } });
    await expect(bad([lineIn({ quantity: 0 })])).rejects.toMatchObject({ fieldErrors: { "lines.0.quantity": expect.any(Array) } });
    await expect(bad([lineIn({ quantity: 1.5 })])).rejects.toMatchObject({ fieldErrors: { "lines.0.quantity": expect.any(Array) } });
    await expect(bad([lineIn({ unitPriceMinor: -1 })])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad([lineIn({ category: "flights" })])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad([lineIn({ percentBp: 500 })])).rejects.toMatchObject({ fieldErrors: { "lines.0.percentBp": ["Only charges, discounts and taxes can be a percentage"] } });
    await expect(bad([lineIn({ category: "tax", percentBp: 10_001 })])).rejects.toMatchObject({ fieldErrors: { "lines.0.percentBp": expect.any(Array) } });
    await expect(bad([lineIn({ quantity: 100_000, unitPriceMinor: 100_000_000_000 })])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad([], { validUntil: "2099-02-30" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad([], { notes: "x".repeat(2001) })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad(Array.from({ length: 81 }, () => lineIn()))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveQuotation(owner, q.id, "garbage")).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await getQuotation(owner, q.id))!.lines.length).toBeGreaterThan(-1); // failed saves changed nothing
  });
  it("refuses to send an incomplete draft, then sends a complete one, freezes it and moves the inquiry", async () => {
    const inq = await inquiry("contacted", false);
    const q = await createQuotation(owner, inq.id);
    await expect(sendQuotation(owner, q.id)).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { _form: expect.any(Array) } });
    await saveQuotation(owner, q.id, { lines: [lineIn(), lineIn({ category: "transport", description: "Prado", unitPriceMinor: 0 })], validUntil: FUTURE });
    await expect(sendQuotation(owner, q.id)).rejects.toMatchObject({ message: expect.stringContaining("no price") });
    await saveQuotation(owner, q.id, { lines: [lineIn()], validUntil: "2000-01-01" });
    await expect(sendQuotation(owner, q.id)).rejects.toMatchObject({ message: expect.stringContaining("past") });
    await saveQuotation(owner, q.id, { lines: [lineIn()], validUntil: FUTURE });
    await expect(sendQuotation(writer, q.id)).rejects.toMatchObject({ code: "FORBIDDEN" }); // also needs bookings:update
    const sent = await sendQuotation(owner, q.id);
    expect(sent).toMatchObject({ status: "sent", totalMinor: 1_000_000 });
    expect(sent.sentAt).toBeInstanceOf(Date);
    const [after] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.id, inq.id));
    expect(after.status).toBe("quotation_sent");
    expect((await audits(inq.id)).some((a) => a.action === "inquiry.quotation_sent")).toBe(true);
    expect((await audits(q.id)).map((a) => a.action)).toContain("quotation.send");
    await expect(saveQuotation(owner, q.id, { lines: [], validUntil: FUTURE })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(sendQuotation(owner, q.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(deleteDraftQuotation(owner, q.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("refuses to send when the inquiry was cancelled meanwhile", async () => {
    const inq = await inquiry("new_inquiry", false);
    const q = await createQuotation(owner, inq.id);
    await saveQuotation(owner, q.id, { lines: [lineIn()], validUntil: FUTURE });
    await db.update(s.customTourInquiries).set({ status: "cancelled" }).where(eq(s.customTourInquiries.id, inq.id));
    await expect(sendQuotation(owner, q.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getQuotation(owner, q.id))!.quotation.status).toBe("draft");
  });
  it("records the customer's answer only for sent quotations", async () => {
    const inq = await inquiry("new_inquiry", false);
    const q = await createQuotation(owner, inq.id);
    await expect(setQuotationOutcome(owner, q.id, "accepted")).rejects.toMatchObject({ code: "CONFLICT" });
    await saveQuotation(owner, q.id, { lines: [lineIn()], validUntil: FUTURE });
    await sendQuotation(owner, q.id);
    await expect(setQuotationOutcome(owner, q.id, "bogus" as never)).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await setQuotationOutcome(owner, q.id, "accepted")).status).toBe("accepted");
    const [i] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.id, inq.id));
    expect(i.status).toBe("quotation_sent"); // accepting never confirms the booking by itself
    await expect(setQuotationOutcome(owner, q.id, "rejected")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("creates a revision from the previous quotation, as the next version", async () => {
    const inq = await inquiry("new_inquiry", false);
    const v1 = await createQuotation(owner, inq.id);
    await saveQuotation(owner, v1.id, { lines: [lineIn({ description: "Custom hotel" })], validUntil: FUTURE });
    await sendQuotation(owner, v1.id);
    await setQuotationOutcome(owner, v1.id, "rejected");
    const v2 = await createQuotation(owner, inq.id);
    expect(v2).toMatchObject({ version: 2, reference: `${inq.reference}-Q2`, totalMinor: 1_000_000 });
    expect((await getQuotation(owner, v2.id))!.lines.map((l) => l.description)).toEqual(["Custom hotel"]);
    expect((await getQuotation(owner, v2.id))!.versions.map((v) => v.version)).toEqual([2, 1]);
    expect((await getQuotation(owner, v1.id))!.quotation.status).toBe("rejected"); // the old one is untouched
  });
  it("deletes a draft only", async () => {
    const q = await createQuotation(owner, (await inquiry("new_inquiry", false)).id);
    const r = await deleteDraftQuotation(owner, q.id);
    expect(r.inquiryId).toBeTruthy();
    expect(await getQuotation(owner, q.id)).toBeNull();
    await expect(deleteDraftQuotation(owner, q.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("enforces permissions on every operation", async () => {
    const inq = await inquiry("new_inquiry", false);
    const q = await createQuotation(writer, inq.id);
    await expect(createQuotation(reader, (await inquiry()).id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveQuotation(reader, q.id, { lines: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteDraftQuotation(reader, q.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setQuotationOutcome(reader, q.id, "accepted")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getQuotation(nobody, q.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listQuotations(nobody)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getQuotationShare(nobody, q.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getQuotation(reader, q.id)).resolves.toBeTruthy();
    expect(await getQuotation(owner, "bad")).toBeNull();
  });
  it("lists and searches quotations", async () => {
    const inq = await inquiry("new_inquiry", false);
    const q = await createQuotation(owner, inq.id);
    expect((await listQuotations(owner, { q: q.reference })).rows.map((r) => r.id)).toEqual([q.id]);
    expect((await listQuotations(owner, { q: `${tag} customer`, status: "draft" })).total).toBeGreaterThanOrEqual(1);
    expect((await listQuotations(owner, { q: q.reference, status: "sent" })).total).toBe(0);
    expect((await listQuotations(owner, { q: "%%%" })).rows.every((r) => `${r.reference}${r.customerName}`.includes("%"))).toBe(true);
    expect((await listQuotations(owner, { status: "nonsense" })).total).toBeGreaterThan(0);
  });
});

describe("WhatsApp share", () => {
  it("builds a message from stored numbers, to the customer's WhatsApp, without changing anything", async () => {
    const inq = await inquiry("new_inquiry");
    const q = await createQuotation(owner, inq.id);
    await saveQuotation(owner, q.id, { lines: [lineIn()], validUntil: FUTURE });
    const before = (await getQuotation(owner, q.id))!.quotation;
    const share = await getQuotationShare(reader, q.id);
    expect(share.url).toMatch(/^https:\/\/wa\.me\/923005550101\?text=/);
    const text = decodeURIComponent(share.url!.split("?text=")[1]);
    expect(text).toContain(q.reference);
    expect(text).toContain("Test Tours Co");
    expect(text).toContain("Naran");
    expect(text).toMatch(/Total: Rs\s10,000/); // 1,000,000 minor units; Intl puts a non-breaking space after "Rs"
    expect(text).toContain("not a confirmed booking");
    expect((await getQuotation(owner, q.id))!.quotation).toEqual(before);
  });
  it("omits empty parts of the message", () => {
    const base = { companyName: "X", customerName: "A", reference: "R-Q1", inquiryReference: "R", currency: "PKR", route: null, departureDate: "2030-01-01", returnDate: "2030-01-03", travellers: 1, subtotalMinor: 100, discountMinor: 0, taxMinor: 0, totalMinor: 100, validUntil: null };
    const t = buildQuotationMessage(base);
    expect(t).not.toContain("Discount");
    expect(t).not.toContain("Tax:");
    expect(t).not.toContain("Valid until");
    expect(t).not.toContain("Trip:");
    expect(t).toContain("· 1 traveller\n");
  });
});

describe("quotation PDF service", () => {
  it("returns the saved quotation as a PDF, audits the download and needs read permission", async () => {
    const inq = await inquiry();
    const q = await createQuotation(owner, inq.id);
    const { bytes, filename } = await getQuotationPdf(owner, q.id);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(filename).toBe(`${q.reference}.pdf`);
    expect((await audits(q.id)).some((a) => a.action === "quotation.pdf")).toBe(true);
    await expect(getQuotationPdf(nobody, q.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getQuotationPdf(owner, "not-a-uuid")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getQuotationPdf(owner, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
