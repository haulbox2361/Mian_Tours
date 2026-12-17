import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { currencyCode, moneyMinor, pk, sampleFlag, timestamps } from "./_common";
import { seasons } from "./catalog";
import { currencies } from "./identity";

/**
 * Admin-controlled pricing rules applied on top of a trip's priced items (Part 07): fees, seasonal surcharges,
 * discounts and taxes. Nothing about them is hardcoded in the application.
 *
 *  - percent rules store basis points (1600 = 16.00%) so no floating-point rate is ever stored;
 *  - fixed rules store an amount in minor units WITH a currency, and are ignored when it differs from the trip's currency;
 *  - a discount may carry a promo `code`: it applies only when the customer enters that code (otherwise it is automatic);
 *  - `season_id` limits a rule to the days of the trip that fall in that season; `valid_from/valid_to` limit it by departure date.
 */
export const pricingAdjustments = pgTable("pricing_adjustments", {
  id: pk(),
  /** Shown to the customer on the estimate. */
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  calc: text("calc").notNull(),
  percentBp: integer("percent_bp"),
  amountMinor: moneyMinor("amount_minor"),
  currencyCode: currencyCode().references(() => currencies.code),
  /** Fixed rules only: once per trip or once per traveller. */
  per: text("per").notNull().default("trip"),
  /** Which price groups a percent fee, surcharge, discount or tax is calculated on. */
  appliesTo: jsonb("applies_to").$type<string[]>().notNull().default(sql`'["accommodation","transport","meals","services"]'::jsonb`),
  seasonId: uuid("season_id").references(() => seasons.id, { onDelete: "cascade" }),
  code: text("code"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  ...sampleFlag,
  ...timestamps,
}, (t) => [
  check("pa_kind", sql`${t.kind} in ('fee','surcharge','discount','tax')`),
  check("pa_calc", sql`${t.calc} in ('percent','fixed')`),
  check("pa_per", sql`${t.per} in ('trip','person')`),
  // NULL passes a CHECK, so every value that must exist is tested with "is not null" explicitly.
  check("pa_value", sql`(${t.calc} = 'percent' and ${t.percentBp} is not null and ${t.percentBp} between 1 and 10000 and ${t.amountMinor} is null and ${t.currencyCode} is null) or (${t.calc} = 'fixed' and ${t.amountMinor} is not null and ${t.amountMinor} > 0 and ${t.currencyCode} is not null and ${t.percentBp} is null)`),
  check("pa_applies_to", sql`jsonb_typeof(${t.appliesTo}) = 'array' and jsonb_array_length(${t.appliesTo}) > 0 and ${t.appliesTo} <@ '["accommodation","transport","meals","services"]'::jsonb`),
  check("pa_code_discount_only", sql`${t.code} is null or ${t.kind} = 'discount'`),
  check("pa_code_format", sql`${t.code} is null or ${t.code} ~ '^[A-Za-z0-9_-]{3,32}$'`),
  check("pa_valid_dates", sql`${t.validFrom} is null or ${t.validTo} is null or ${t.validTo} >= ${t.validFrom}`),
  uniqueIndex("pa_code_uidx").on(sql`lower(${t.code})`).where(sql`${t.code} is not null`),
  index("pa_active_idx").on(t.isActive, t.kind),
]);
