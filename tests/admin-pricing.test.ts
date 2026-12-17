import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { computeTotals, selectAdjustments } from "@/lib/pricing";
import type { Actor } from "@/server/admin/actor";
import {
  createAdjustment, createSeason, deleteAdjustment, deleteSeason, getAdjustment, listAdjustments, listSeasons,
  setAdjustmentActive, setSeasonActive, updateAdjustment, updateSeason,
} from "@/server/admin/pricing-rules";
import { loadAdjustments } from "@/server/planner/adjustments";

afterAll(async () => {
  await db.delete(s.pricingAdjustments).where(like(s.pricingAdjustments.name, `${tag}%`));
  await db.delete(s.seasons).where(like(s.seasons.name, `${tag}%`));
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
  await pg.end();
});

const tag = `pr${Date.now()}`;
const owner: Actor = { id: null, label: `${tag} owner`, permissions: ["*"] };
const reader: Actor = { id: null, label: `${tag} reader`, permissions: ["pricing:read"] };
const nobody: Actor = { id: null, label: `${tag} nobody`, permissions: [] };
const percent = (over: Record<string, unknown> = {}) => ({ name: `${tag} rule`, kind: "fee", calc: "percent", percentBp: 500, appliesTo: ["accommodation"], ...over });
const season = (over: Record<string, unknown> = {}) => ({ name: `${tag} summer`, startDate: "2031-06-01", endDate: "2031-08-31", priority: 2, ...over });
const audits = (id: string) => db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id));

describe("pricing rules (service, real PostgreSQL)", () => {
  it("creates a percentage rule, normalises fixed-only fields away, and writes an audit log", async () => {
    const r = await createAdjustment(owner, percent({ amountMinor: 999, currencyCode: "PKR", per: "person" }));
    expect(r).toMatchObject({ calc: "percent", percentBp: 500, amountMinor: null, currencyCode: null, per: "trip", isSample: false, isActive: true });
    const log = await audits(r.id);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: "pricing.rule.create", entityType: "pricing_adjustment", actorLabel: owner.label });
  });
  it("creates a fixed per-traveller rule in an enabled currency", async () => {
    const r = await createAdjustment(owner, { name: `${tag} permit`, kind: "fee", calc: "fixed", amountMinor: 250_000, currencyCode: "pkr", per: "person", appliesTo: ["services"] });
    expect(r).toMatchObject({ calc: "fixed", amountMinor: 250_000, currencyCode: "PKR", per: "person", percentBp: null });
  });
  it("rejects invalid input with per-field messages", async () => {
    const bad = (raw: unknown) => createAdjustment(owner, raw);
    await expect(bad(percent({ name: "x" }))).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { name: expect.any(Array) } });
    await expect(bad(percent({ percentBp: null }))).rejects.toMatchObject({ fieldErrors: { percentBp: expect.any(Array) } });
    await expect(bad(percent({ percentBp: 10_001 }))).rejects.toMatchObject({ fieldErrors: { percentBp: expect.any(Array) } });
    await expect(bad(percent({ calc: "fixed", amountMinor: null, currencyCode: "PKR" }))).rejects.toMatchObject({ fieldErrors: { amountMinor: expect.any(Array) } });
    await expect(bad(percent({ calc: "fixed", amountMinor: 100, currencyCode: null }))).rejects.toMatchObject({ fieldErrors: { currencyCode: expect.any(Array) } });
    await expect(bad(percent({ appliesTo: [] }))).rejects.toMatchObject({ fieldErrors: { appliesTo: expect.any(Array) } });
    await expect(bad(percent({ appliesTo: ["flights"] }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(bad(percent({ kind: "tax", code: "TAXCODE" }))).rejects.toMatchObject({ fieldErrors: { code: ["Promo codes can only be used on discounts"] } });
    await expect(bad(percent({ kind: "discount", code: "no spaces" }))).rejects.toMatchObject({ fieldErrors: { code: expect.any(Array) } });
    await expect(bad(percent({ validFrom: "2030-05-02", validTo: "2030-05-01" }))).rejects.toMatchObject({ fieldErrors: { validTo: expect.any(Array) } });
    await expect(bad(percent({ validFrom: "2030-02-31" }))).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("rejects a disabled currency and an unknown season", async () => {
    await expect(createAdjustment(owner, { name: `${tag} usd`, kind: "fee", calc: "fixed", amountMinor: 100, currencyCode: "USD", appliesTo: ["services"] })).rejects.toMatchObject({ fieldErrors: { currencyCode: expect.any(Array) } });
    await expect(createAdjustment(owner, percent({ seasonId: crypto.randomUUID() }))).rejects.toMatchObject({ fieldErrors: { seasonId: expect.any(Array) } });
  });
  it("enforces unique promo codes case-insensitively", async () => {
    await createAdjustment(owner, percent({ name: `${tag} code a`, kind: "discount", code: `${tag}SAVE` }));
    await expect(createAdjustment(owner, percent({ name: `${tag} code b`, kind: "discount", code: `${tag}save` }))).rejects.toMatchObject({ code: "CONFLICT", fieldErrors: { code: expect.any(Array) } });
  });
  it("updates a rule, logs only what changed, and does not log a no-op", async () => {
    const r = await createAdjustment(owner, percent({ name: `${tag} upd` }));
    const u = await updateAdjustment(owner, r.id, percent({ name: `${tag} upd`, percentBp: 750 }));
    expect(u.percentBp).toBe(750);
    const updates = (await audits(r.id)).filter((l) => l.action === "pricing.rule.update");
    expect(updates).toHaveLength(1);
    expect(updates[0].changes).toEqual({ percentBp: { from: 500, to: 750 } });
    await updateAdjustment(owner, r.id, percent({ name: `${tag} upd`, percentBp: 750 }));
    expect((await audits(r.id)).filter((l) => l.action === "pricing.rule.update")).toHaveLength(1);
    await expect(updateAdjustment(owner, crypto.randomUUID(), percent())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("switching a rule from percent to fixed clears the percentage (CHECK constraints stay satisfied)", async () => {
    const r = await createAdjustment(owner, percent({ name: `${tag} switch` }));
    const u = await updateAdjustment(owner, r.id, { name: `${tag} switch`, kind: "fee", calc: "fixed", amountMinor: 5000, currencyCode: "PKR", appliesTo: ["accommodation"] });
    expect(u).toMatchObject({ calc: "fixed", percentBp: null, amountMinor: 5000 });
  });
  it("disables, enables and deletes, with audit entries", async () => {
    const r = await createAdjustment(owner, percent({ name: `${tag} life` }));
    expect((await setAdjustmentActive(owner, r.id, false)).isActive).toBe(false);
    expect((await setAdjustmentActive(owner, r.id, true)).isActive).toBe(true);
    await deleteAdjustment(owner, r.id);
    expect(await getAdjustment(owner, r.id)).toBeNull();
    expect((await audits(r.id)).map((l) => l.action).sort()).toEqual(["pricing.rule.create", "pricing.rule.delete", "pricing.rule.disable", "pricing.rule.enable"]);
    await expect(deleteAdjustment(owner, r.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setAdjustmentActive(owner, crypto.randomUUID(), true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("treats a malformed id from a URL as not found instead of a database error", async () => {
    expect(await getAdjustment(owner, "not-a-uuid")).toBeNull();
    await expect(updateAdjustment(owner, "not-a-uuid", percent())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setAdjustmentActive(owner, "1; drop table users", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteAdjustment(owner, "")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateSeason(owner, "abc", season())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteSeason(owner, "abc")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setSeasonActive(owner, "abc", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("checks permissions on the server for every operation", async () => {
    const r = await createAdjustment(owner, percent({ name: `${tag} perm` }));
    await expect(listAdjustments(nobody)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getAdjustment(nobody, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createAdjustment(reader, percent())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateAdjustment(reader, r.id, percent())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setAdjustmentActive(reader, r.id, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteAdjustment(reader, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listAdjustments(reader)).resolves.toEqual(expect.any(Array));
    expect((await getAdjustment(owner, r.id))?.isActive).toBe(true);
  });
  it("feeds the pricing engine: an active discount code applies, a disabled one does not", async () => {
    const code = `${tag}ENG`;
    const r = await createAdjustment(owner, { name: `${tag} engine`, kind: "discount", calc: "percent", percentBp: 1000, appliesTo: ["accommodation", "transport", "meals", "services"], code });
    const totals = async (enter: string) => {
      const { adjustments, codeStatus } = selectAdjustments(await loadAdjustments(), { currency: "PKR", departureDate: "2030-06-01", code: enter });
      return { codeStatus, t: computeTotals({ groupSubtotals: { accommodation: 100_000, transport: 0, meals: 0, services: 0 }, travellers: 2, tripDays: 3, seasonDays: () => 0, adjustments }) };
    };
    const on = await totals(code.toLowerCase());
    expect(on.codeStatus).toBe("applied");
    expect(on.t.discountMinor).toBe(10_000);
    expect((await totals("")).t.discountMinor).toBe(0);
    await setAdjustmentActive(owner, r.id, false);
    const off = await totals(code);
    expect(off.codeStatus).toBe("invalid");
    expect(off.t.discountMinor).toBe(0);
  });
});

describe("seasons (service, real PostgreSQL)", () => {

  it("creates, updates, disables and lists with usage counts", async () => {
    const created = await createSeason(owner, season());
    expect(created).toMatchObject({ priority: 2, isActive: true, isSample: false });
    const updated = await updateSeason(owner, created.id, season({ endDate: "2031-09-15" }));
    expect(updated.endDate).toBe("2031-09-15");
    expect((await audits(created.id)).find((l) => l.action === "season.update")?.changes).toEqual({ endDate: { from: "2031-08-31", to: "2031-09-15" } });
    expect((await setSeasonActive(owner, created.id, false)).isActive).toBe(false);
    const listed = (await listSeasons(owner)).find((x) => x.id === created.id);
    expect(listed).toMatchObject({ rateCount: 0, ruleCount: 0 });
  });
  it("rejects bad dates", async () => {
    await expect(createSeason(owner, season({ endDate: "2031-05-31" }))).rejects.toMatchObject({ fieldErrors: { endDate: expect.any(Array) } });
    await expect(createSeason(owner, season({ startDate: "nope" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createSeason(owner, season({ name: "a" }))).rejects.toMatchObject({ fieldErrors: { name: expect.any(Array) } });
  });
  it("refuses to delete a season that rates or rules use, and deletes an unused one", async () => {
    const used = await createSeason(owner, season({ name: `${tag} used` }));
    const rule = await createAdjustment(owner, percent({ name: `${tag} seasonal`, kind: "surcharge", seasonId: used.id }));
    await expect(deleteSeason(owner, used.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await listSeasons(owner)).find((x) => x.id === used.id)?.ruleCount).toBe(1);
    await deleteAdjustment(owner, rule.id);
    await deleteSeason(owner, used.id);
    expect((await listSeasons(owner)).some((x) => x.id === used.id)).toBe(false);
    await expect(deleteSeason(owner, used.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("never lets a season with seasonal room rates be deleted (the database would erase those rates)", async () => {
    const [dest] = await db.select({ id: s.destinations.id }).from(s.destinations).limit(1);
    const sea = await createSeason(owner, season({ name: `${tag} rates` }));
    const [hotel] = await db.insert(s.hotels).values({ slug: `${tag}-h`, name: `${tag} hotel`, destinationId: dest.id }).returning();
    const [room] = await db.insert(s.roomTypes).values({ hotelId: hotel.id, name: "Room", maxOccupancy: 2 }).returning();
    await db.insert(s.roomRates).values({ roomTypeId: room.id, seasonId: sea.id, priceMinor: 100_000 });
    expect((await listSeasons(owner)).find((x) => x.id === sea.id)).toMatchObject({ rateCount: 1, ruleCount: 0 });
    await expect(deleteSeason(owner, sea.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.select().from(s.roomRates).where(eq(s.roomRates.roomTypeId, room.id))).toHaveLength(1);
    await db.delete(s.hotels).where(inArray(s.hotels.id, [hotel.id]));
    await deleteSeason(owner, sea.id);
  });
  it("checks permissions on the server", async () => {
    await expect(createSeason(reader, season())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listSeasons(nobody)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteSeason(reader, crypto.randomUUID())).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
