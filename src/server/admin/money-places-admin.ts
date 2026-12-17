/** Currencies, exchange rates, regions and cities. Super Admin changes them; Managers can look. */
import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { cities, companySettings, countries, currencies, exchangeRates, regions } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { isUniqueViolation, isUuid } from "./_shared";

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const fields: Record<string, string[]> = {};
  for (const i of r.error.issues) (fields[String(i.path[0])] ??= []).push(i.message);
  throw new AppError("Please check the highlighted fields.", "VALIDATION", fields);
}
const homeCurrency = async () => (await db.select({ c: companySettings.defaultCurrency }).from(companySettings).where(eq(companySettings.id, 1)))[0]?.c ?? "PKR";

export async function listCurrencies(actor: Actor) {
  requirePermission(actor, "settings:read");
  const [rows, rates, home] = await Promise.all([
    db.select().from(currencies).orderBy(asc(currencies.code)),
    db.select().from(exchangeRates).orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.createdAt)),
    homeCurrency(),
  ]);
  return { home, currencies: rows.map((c) => ({ ...c, rate: rates.find((r) => r.baseCurrency === c.code && r.quoteCurrency === home) ?? null })) };
}

const currencyInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Three letters, e.g. USD or AED."),
  name: z.string().trim().min(2, "Enter the currency name.").max(60),
  symbol: z.string().trim().min(1, "Enter a symbol.").max(8),
});

export async function addCurrency(actor: Actor, raw: unknown) {
  requirePermission(actor, "settings:write");
  const v = parse(currencyInput, raw);
  // Prices are stored in hundredths, so a currency with 0 or 3 decimal places would be shown wrongly.
  const decimals = new Intl.NumberFormat("en", { style: "currency", currency: v.code }).resolvedOptions().maximumFractionDigits;
  if (decimals !== 2) throw new AppError("Only currencies with 2 decimal places are supported.", "VALIDATION", { code: ["Not supported."] });
  try {
    await db.transaction(async (tx) => {
      await tx.insert(currencies).values({ ...v, decimalPlaces: 2, isActive: true });
      await writeAudit(tx, actor, { action: "currency.create", entityType: "currency", summary: v.code });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This currency is already in the list.", "CONFLICT", { code: ["Already added."] });
    throw err;
  }
}

/** Switching one off stops new prices in it. Existing prices and bookings keep their currency. */
export async function setCurrencyActive(actor: Actor, code: string, active: boolean) {
  requirePermission(actor, "settings:write");
  if (!active && code === (await homeCurrency())) throw new AppError("The home currency cannot be switched off.", "CONFLICT");
  await db.transaction(async (tx) => {
    const [row] = await tx.update(currencies).set({ isActive: active }).where(eq(currencies.code, code)).returning({ code: currencies.code });
    if (!row) throw new AppError("Currency not found.", "NOT_FOUND");
    await writeAudit(tx, actor, { action: "currency.update", entityType: "currency", summary: `${code} ${active ? "on" : "off"}` });
  });
}

const rateInput = z.object({
  currency: z.string().length(3, "Choose a currency."),
  rate: z.string().trim().regex(/^\d{1,9}(\.\d{1,8})?$/, "Enter a number, e.g. 278.50").refine((v) => Number(v) > 0, "Must be more than zero."),
});

/** Each save adds a new dated rate; older ones stay as history. */
export async function addExchangeRate(actor: Actor, raw: unknown) {
  requirePermission(actor, "settings:write");
  const v = parse(rateInput, raw);
  const home = await homeCurrency();
  const [known] = await db.select({ code: currencies.code }).from(currencies).where(eq(currencies.code, v.currency));
  if (!known || v.currency === home) throw new AppError("Choose a foreign currency.", "VALIDATION", { currency: ["Choose from the list."] });
  await db.transaction(async (tx) => {
    await tx.insert(exchangeRates).values({ baseCurrency: v.currency, quoteCurrency: home, rate: v.rate, source: "admin" });
    await writeAudit(tx, actor, { action: "exchange_rate.create", entityType: "currency", summary: `1 ${v.currency} = ${v.rate} ${home}` });
  });
}

const slugify = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const placeName = z.string().trim().min(2, "Enter the name.").max(80).refine((v) => slugify(v) !== "", "Use English letters.");

export async function listPlaces(actor: Actor, countryId: string) {
  requirePermission(actor, "settings:read");
  if (!isUuid(countryId)) return { regions: [], cities: [] };
  const [r, c] = await Promise.all([
    db.select().from(regions).where(eq(regions.countryId, countryId)).orderBy(asc(regions.name)),
    db.select({ city: cities }).from(cities).innerJoin(regions, eq(regions.id, cities.regionId)).where(eq(regions.countryId, countryId)).orderBy(asc(cities.name)),
  ]);
  return { regions: r, cities: c.map((x) => x.city) };
}

export async function addRegion(actor: Actor, countryId: string, raw: unknown) {
  requirePermission(actor, "settings:write");
  const v = parse(z.object({ name: placeName }), raw);
  const [country] = isUuid(countryId) ? await db.select({ id: countries.id }).from(countries).where(eq(countries.id, countryId)) : [];
  if (!country) throw new AppError("Country not found.", "NOT_FOUND");
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.insert(regions).values({ countryId, name: v.name, slug: slugify(v.name) }).returning({ id: regions.id });
      await writeAudit(tx, actor, { action: "region.create", entityType: "region", entityId: row.id, summary: v.name });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This region already exists.", "CONFLICT", { name: ["Already added."] });
    throw err;
  }
}

export async function addCity(actor: Actor, countryId: string, raw: unknown) {
  requirePermission(actor, "settings:write");
  const v = parse(z.object({ name: placeName, regionId: z.string().uuid("Choose a region."), isDepartureCity: z.coerce.boolean() }), raw);
  const [region] = await db.select({ countryId: regions.countryId }).from(regions).where(eq(regions.id, v.regionId));
  if (!region || region.countryId !== countryId) throw new AppError("Choose a region of this country.", "VALIDATION", { regionId: ["Not in this country."] });
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.insert(cities).values({ ...v, slug: slugify(v.name) }).returning({ id: cities.id });
      await writeAudit(tx, actor, { action: "city.create", entityType: "city", entityId: row.id, summary: v.name });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("This city already exists in the region.", "CONFLICT", { name: ["Already added."] });
    throw err;
  }
}

export async function setDepartureCity(actor: Actor, cityId: string, departure: boolean) {
  requirePermission(actor, "settings:write");
  await db.transaction(async (tx) => {
    const [row] = isUuid(cityId) ? await tx.update(cities).set({ isDepartureCity: departure }).where(eq(cities.id, cityId)).returning({ name: cities.name }) : [];
    if (!row) throw new AppError("City not found.", "NOT_FOUND");
    await writeAudit(tx, actor, { action: "city.update", entityType: "city", entityId: cityId, summary: `${row.name}: departure ${departure ? "on" : "off"}` });
  });
}
