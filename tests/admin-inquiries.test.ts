import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { changeInquiryStatus } from "@/server/admin/inquiries";
import { INQUIRY_PAGE_SIZE, addInquiryNote, escapeLike, exportInquiriesCsv, getInquiryDetail, listInquiries, parseInquiryFilters } from "@/server/admin/inquiry-admin";
import type { Actor } from "@/server/admin/actor";

const tag = `inq${Date.now().toString(36)}`;
const owner: Actor = { id: null, label: `${tag} owner`, permissions: ["*"] };
const reader: Actor = { id: null, label: `${tag} reader`, permissions: ["bookings:assign", "bookings:read"] };
const noteOnly: Actor = { id: null, label: `${tag} noter`, permissions: ["bookings:assign", "bookings:read", "notes:write"] };
const nobody: Actor = { id: null, label: `${tag} nobody`, permissions: [] };
const f = (o: Record<string, string> = {}) => parseInquiryFilters({ q: tag, ...o });

let alice: typeof s.customers.$inferSelect, bob: typeof s.customers.$inferSelect;
const made: string[] = [];

async function inquiry(customerId: string, n: number, over: Partial<typeof s.customTourInquiries.$inferInsert> = {}) {
  const [row] = await db.insert(s.customTourInquiries).values({
    reference: `${tag.toUpperCase()}-${String(n).padStart(3, "0")}`, customerId, departureCity: "Lahore", departureDate: "2031-07-01", returnDate: "2031-07-06",
    adults: 2, children: 1, currencyCode: "PKR", estimatedTotalMinor: 5_000_000 + n, ...over,
  }).returning();
  made.push(row.id);
  return row;
}

beforeAll(async () => {
  [alice] = await db.insert(s.customers).values({ fullName: `${tag} Alice Khan`, phone: "+92 300 1112223", phoneNormalized: `${tag.length}923001112223`.slice(-12) + tag.slice(0, 3).replace(/\D/g, "7"), email: `${tag}.alice@example.com` }).returning();
  [bob] = await db.insert(s.customers).values({ fullName: `=HYPERLINK("http://evil","${tag} Bob")`, phone: "0321 5556667", phoneNormalized: `923215556667${tag.length}`, whatsappNumber: "0321 5556667" }).returning();
});

afterAll(async () => {
  await db.delete(s.internalNotes).where(inArray(s.internalNotes.entityId, made));
  await db.delete(s.customTourInquiries).where(like(s.customTourInquiries.reference, `${tag.toUpperCase()}-%`));
  await db.delete(s.customers).where(inArray(s.customers.id, [alice.id, bob.id]));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
  await pg.end();
});

describe("inquiry list", () => {
  it("searches by reference, name, email and phone digits, and ignores LIKE wildcards typed by staff", async () => {
    const a1 = await inquiry(alice.id, 1);
    await inquiry(bob.id, 2, { status: "contacted" });
    const byRef = await listInquiries(owner, parseInquiryFilters({ q: a1.reference }));
    expect(byRef.rows.map((r) => r.id)).toEqual([a1.id]);
    expect((await listInquiries(owner, f({ q: `${tag} alice` }))).total).toBe(1);
    expect((await listInquiries(owner, parseInquiryFilters({ q: `${tag}.alice@EXAMPLE` }))).total).toBe(1);
    expect((await listInquiries(owner, parseInquiryFilters({ q: "300 111 2223" }))).rows.some((r) => r.id === a1.id)).toBe(true);
    expect((await listInquiries(owner, parseInquiryFilters({ q: "%" }))).rows.every((r) => `${r.customerName}${r.reference}${r.phone}${r.email ?? ""}`.includes("%"))).toBe(true);
    expect((await listInquiries(owner, parseInquiryFilters({ q: `${tag}_` }))).total).toBe(0);
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
  it("shows the route, travellers and totals, newest first, with status counts", async () => {
    const rows = (await listInquiries(owner, f())).rows;
    const times = rows.map((r) => r.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(rows.find((r) => r.customerName.includes("Alice"))).toMatchObject({ adults: 2, children: 1, currencyCode: "PKR", places: null });
    const { statusCounts } = await listInquiries(owner, f());
    expect(statusCounts.contacted).toBeGreaterThanOrEqual(1);
    expect(statusCounts.new_inquiry).toBeGreaterThanOrEqual(1);
  });
  it("filters by status, open group, and received date", async () => {
    expect((await listInquiries(owner, f({ status: "contacted" }))).rows.every((r) => r.status === "contacted")).toBe(true);
    expect((await listInquiries(owner, f({ status: "contacted" }))).total).toBe(1);
    const open = await listInquiries(owner, f({ status: "open" }));
    expect(open.total).toBe(2);
    await inquiry(alice.id, 3, { status: "cancelled" });
    expect((await listInquiries(owner, f({ status: "open" }))).total).toBe(2);
    expect((await listInquiries(owner, f({ status: "all" }))).total).toBe(3);
    const today = new Date().toISOString().slice(0, 10);
    expect((await listInquiries(owner, f({ from: today, to: today }))).total).toBe(3);
    expect((await listInquiries(owner, f({ from: "2000-01-01", to: "2000-01-02" }))).total).toBe(0);
    expect((await listInquiries(owner, f({ from: "2999-01-01" }))).total).toBe(0);
  });
  it("falls back to no filter for invalid values instead of failing", () => {
    expect(parseInquiryFilters({ status: "bogus", from: "31/12/2030", to: "x", page: "-4", q: "  hi  " })).toEqual({ q: "hi", status: "all", assigned: "all", from: null, to: null, page: 1 });
    expect(parseInquiryFilters({ page: "abc" }).page).toBe(1);
    expect(parseInquiryFilters({ q: ["a", "b"] }).q).toBe("a");
  });
  it("paginates", async () => {
    for (let n = 10; n < 10 + INQUIRY_PAGE_SIZE; n++) await inquiry(alice.id, n, { planFingerprint: null });
    const p1 = await listInquiries(owner, f());
    expect(p1.total).toBe(3 + INQUIRY_PAGE_SIZE);
    expect(p1.rows).toHaveLength(INQUIRY_PAGE_SIZE);
    expect(p1.pageCount).toBe(2);
    const p2 = await listInquiries(owner, f({ page: "2" }));
    expect(p2.rows).toHaveLength(3);
    expect(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size).toBe(3 + INQUIRY_PAGE_SIZE);
    expect((await listInquiries(owner, f({ page: "99" }))).rows).toHaveLength(0);
  });
  it("needs bookings:read", async () => {
    await expect(listInquiries(nobody, f())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listInquiries(reader, f())).resolves.toBeTruthy();
  });
});

describe("inquiry detail, notes and status changes", () => {
  let inq: typeof s.customTourInquiries.$inferSelect;
  beforeAll(async () => {
    inq = await inquiry(alice.id, 900);
    const [, d2] = await db.insert(s.inquiryDestinations).values([
      { inquiryId: inq.id, destinationNameSnapshot: "Naran", position: 0, nights: 2 }, { inquiryId: inq.id, destinationNameSnapshot: "Hunza", position: 1, nights: 3 },
    ]).returning();
    await db.insert(s.inquirySelections).values([
      { inquiryId: inq.id, inquiryDestinationId: d2.id, kind: "hotel_room", nameSnapshot: "Serena — Deluxe", quantity: 1, units: 3, unitPriceMinor: 1_000_000, lineTotalMinor: 3_000_000, currencyCode: "PKR", details: { group: "accommodation" } },
      { inquiryId: inq.id, kind: "vehicle", nameSnapshot: "Prado", quantity: 1, units: 5, unitPriceMinor: null, lineTotalMinor: null, currencyCode: "PKR", details: { group: "transport", needsQuote: true } },
    ]);
    await db.insert(s.inquiryPriceSnapshots).values({ inquiryId: inq.id, engineVersion: "t", currencyCode: "PKR", grandTotalMinor: 3_000_000, perPersonMinor: 1_000_000, breakdown: { discountCode: "SAVE", estimate: { currency: "PKR", grandTotalMinor: 3_000_000 } } });
    await db.insert(s.customTourInquiries).values({ reference: `${tag.toUpperCase()}-901`, customerId: alice.id, departureCity: "Lahore", departureDate: "2031-08-01", returnDate: "2031-08-03", adults: 1, currencyCode: "PKR", status: "completed" }).then(async () => {
      const [o] = await db.select({ id: s.customTourInquiries.id }).from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, `${tag.toUpperCase()}-901`)); made.push(o.id);
    });
  });

  it("loads the customer, route in order, selections, snapshot and the customer's other inquiries", async () => {
    const d = (await getInquiryDetail(reader, inq.id))!;
    expect(d.customer.fullName).toContain("Alice");
    expect(d.places.map((p) => p.destinationNameSnapshot)).toEqual(["Naran", "Hunza"]);
    expect(d.selections.map((x) => x.nameSnapshot).sort()).toEqual(["Prado", "Serena — Deluxe"]);
    expect(d.snapshot).toMatchObject({ grandTotalMinor: 3_000_000, discountCode: "SAVE" });
    expect(d.otherInquiries.some((o) => o.reference.endsWith("-901"))).toBe(true);
    expect(d.otherInquiries.some((o) => o.id === inq.id)).toBe(false);
    expect((await listInquiries(owner, parseInquiryFilters({ q: inq.reference }))).rows[0].places).toBe("Naran → Hunza");
  });
  it("returns null for unknown or malformed ids and needs bookings:read", async () => {
    expect(await getInquiryDetail(owner, crypto.randomUUID())).toBeNull();
    expect(await getInquiryDetail(owner, "not-a-uuid")).toBeNull();
    await expect(getInquiryDetail(nobody, inq.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("adds internal notes, audits them, validates and enforces notes:write", async () => {
    const note = await addInquiryNote(noteOnly, inq.id, "  Customer prefers evening calls  ");
    expect(note.body).toBe("Customer prefers evening calls");
    const d = (await getInquiryDetail(owner, inq.id))!;
    expect(d.notes.map((n) => n.body)).toContain("Customer prefers evening calls");
    expect(d.activity.some((a) => a.action === "inquiry.note" && a.actorLabel === noteOnly.label)).toBe(true);
    await expect(addInquiryNote(owner, inq.id, "   ")).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { note: expect.any(Array) } });
    await expect(addInquiryNote(owner, inq.id, "x".repeat(2001))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addInquiryNote(owner, inq.id, 42)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addInquiryNote(reader, inq.id, "hi")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addInquiryNote(owner, crypto.randomUUID(), "hi")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(addInquiryNote(owner, "bad-id", "hi")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("changes status along the allowed path with a note, and refuses everything else", async () => {
    const staff: Actor = { id: null, label: `${tag} staff`, permissions: ["bookings:assign", "bookings:read", "bookings:update"] };
    await expect(changeInquiryStatus(reader, inq.id, "contacted")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(changeInquiryStatus(staff, inq.id, "confirmed")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(changeInquiryStatus(staff, inq.id, "bogus" as never)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(changeInquiryStatus(staff, "bad-id", "contacted")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await changeInquiryStatus(staff, inq.id, "contacted", { note: "Called, will send quote" })).status).toBe("contacted");
    const d = (await getInquiryDetail(owner, inq.id))!;
    expect(d.notes.map((n) => n.body)).toContain("Called, will send quote");
    expect(d.activity.some((a) => a.action === "inquiry.contacted" && a.actorLabel === staff.label)).toBe(true);
    await changeInquiryStatus(staff, inq.id, "cancelled");
    await expect(changeInquiryStatus(staff, inq.id, "contacted")).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("CSV export", () => {
  it("exports the filtered rows, neutralises formulas in customer names, audits itself and needs bookings:read", async () => {
    await inquiry(bob.id, 950, { status: "new_inquiry" });
    const { csv, count } = await exportInquiriesCsv(owner, f());
    const lines = csv.trim().split("\r\n");
    expect(lines[0].split(",")[0]).toBe("Reference");
    expect(count).toBeGreaterThan(3);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""${tag} Bob"")"`);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(csv).toContain("50000"); // 500.00 style amounts are plain numbers, not formatted currency
    const only = await exportInquiriesCsv(owner, f({ status: "cancelled" }));
    expect(only.csv.trim().split("\r\n")).toHaveLength(1 + only.count);
    const log = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "inquiry.export"));
    expect(log.some((l) => l.actorLabel === owner.label && l.summary?.startsWith("Exported"))).toBe(true);
    await expect(exportInquiriesCsv(nobody, f())).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
