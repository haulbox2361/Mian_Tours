import { readFileSync } from "node:fs";
import { and, eq, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import { normalizePhone } from "@/lib/validation";
import type { Actor } from "@/server/admin/actor";
import { saveCountry, setInternationalEnabled, getInternationalEnabled } from "@/server/admin/international-admin";
import { addCity, addCurrency, addExchangeRate, addRegion, listCurrencies, listPlaces, setCurrencyActive } from "@/server/admin/money-places-admin";
import { setServiceRate } from "@/server/admin/services-admin";
import { loadPlannerCatalog } from "@/server/planner/catalog";
import { latestRate } from "@/server/public/rates";

const boss: Actor = { id: null, label: "p11", permissions: ["*"] };
const manager: Actor = { id: null, label: "m", permissions: ROLE_PERMISSIONS.manager };
let countryId: string, serviceId: string, before: boolean;

async function cleanup() {
  await db.delete(s.services).where(like(s.services.slug, "p11-%"));
  await db.delete(s.exchangeRates).where(eq(s.exchangeRates.baseCurrency, "CHF"));
  await db.delete(s.currencies).where(eq(s.currencies.code, "CHF"));
  const [c] = await db.select().from(s.countries).where(eq(s.countries.isoCode, "ZY"));
  if (c) {
    await db.execute(sql`delete from cities where region_id in (select id from regions where country_id = ${c.id})`);
    await db.delete(s.regions).where(eq(s.regions.countryId, c.id));
    await db.delete(s.countries).where(eq(s.countries.id, c.id));
  }
  await db.delete(s.customers).where(like(s.customers.fullName, "p11-%"));
}
beforeAll(async () => {
  await cleanup();
  before = await getInternationalEnabled(boss);
  countryId = (await saveCountry(boss, null, { name: "Otherland", isoCode: "ZY", isEnabled: true })).id;
  serviceId = (await db.insert(s.services).values({ slug: "p11-service", name: "p11", category: "other", pricingUnit: "per_trip" }).returning())[0].id;
});
afterAll(async () => { await setInternationalEnabled(boss, before); await cleanup(); });

describe("currencies and rates", () => {
  it("are managed by a Super Admin, two-decimal currencies only", async () => {
    await expect(addCurrency(manager, { code: "CHF", name: "Franc", symbol: "Fr" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addCurrency(boss, { code: "JPY", name: "Yen", symbol: "¥" })).rejects.toMatchObject({ code: "VALIDATION" });
    await addCurrency(boss, { code: "chf", name: "Swiss Franc", symbol: "Fr" });
    await expect(addCurrency(boss, { code: "CHF", name: "Again", symbol: "Fr" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(setCurrencyActive(boss, "PKR", false)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await listCurrencies(manager)).currencies.find((c) => c.code === "CHF")?.isActive).toBe(true);
  });
  it("use the newest rate and keep history", async () => {
    await addExchangeRate(boss, { currency: "CHF", rate: "300" });
    await addExchangeRate(boss, { currency: "CHF", rate: "310.5" });
    expect((await latestRate("CHF", "PKR"))?.rate).toBe(310.5);
    expect(await db.select().from(s.exchangeRates).where(eq(s.exchangeRates.baseCurrency, "CHF"))).toHaveLength(2);
    for (const rate of ["0", "-1", "abc"]) await expect(addExchangeRate(boss, { currency: "CHF", rate })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("allow one rate per season in each currency", async () => {
    const set = (currencyCode: string, priceMinor: number) => setServiceRate(boss, serviceId, { seasonId: null, priceMinor, currencyCode });
    await set("PKR", 1000); await set("CHF", 20); await set("PKR", 1500);
    const rows = await db.select().from(s.serviceRates).where(eq(s.serviceRates.serviceId, serviceId));
    expect(rows.map((r) => `${r.currencyCode}:${r.priceMinor}`).sort()).toEqual(["CHF:20", "PKR:1500"]);
  });
});

describe("regions and cities", () => {
  it("add places whose departure cities follow the international switch", async () => {
    await addRegion(boss, countryId, { name: "North Coast" });
    await expect(addRegion(boss, countryId, { name: "North Coast" })).rejects.toMatchObject({ code: "CONFLICT" });
    const region = (await listPlaces(boss, countryId)).regions[0];
    await addCity(boss, countryId, { name: "Port Demo", regionId: region.id, isDepartureCity: true });
    const offered = async () => (await loadPlannerCatalog()).cities.some((c) => c.name === "Port Demo");
    await setInternationalEnabled(boss, false); expect(await offered()).toBe(false);
    await setInternationalEnabled(boss, true); expect(await offered()).toBe(true);
    await expect(addCity(manager, countryId, { name: "X Town", regionId: region.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("phone numbers", () => {
  it("treat local and international spellings as one number", () => {
    for (const v of ["0300 1234567", "+92 300 1234567", "0092-300-1234567", "92 (300) 1234567", "+92 0300 1234567"]) expect(normalizePhone(v), v).toBe("923001234567");
    expect(normalizePhone("+971 50 123 4567")).toBe("971501234567");
    expect(normalizePhone("042 35761234")).toBe("924235761234");
  });
  it("migrates old rows without merging or deleting anyone", async () => {
    const add = (name: string, n: string) => db.insert(s.customers).values({ fullName: `p11-${name}`, phone: n, phoneNormalized: n });
    await add("old", "03118880001"); await add("taken-old", "03118880002"); await add("taken-new", "923118880002");
    await db.execute(sql.raw(readFileSync("drizzle/0008_phone_normalization.sql", "utf8")));
    const rows = await db.select().from(s.customers).where(and(like(s.customers.fullName, "p11-%")));
    expect(Object.fromEntries(rows.map((r) => [r.fullName, r.phoneNormalized]))).toEqual({ "p11-old": "923118880001", "p11-taken-old": "03118880002", "p11-taken-new": "923118880002" });
  });
});
