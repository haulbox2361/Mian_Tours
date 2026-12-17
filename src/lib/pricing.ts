/**
 * Central pricing engine (Part 07). Pure and deterministic: no database, no React.
 *
 * It turns the priced items of a trip (already summed into four groups by the planner) plus the admin's pricing rules
 * into the totals the customer sees: charges, discounts, taxes, estimated grand total.
 *
 * Rules, in the order they are applied
 *   1. Subtotal S = accommodation + transport + meals + services (only items that could be priced).
 *   2. Fees and seasonal surcharges are added.                                   gross = S + charges
 *   3. Discounts are subtracted, never below zero.                               net   = gross - discounts
 *   4. Taxes are added, calculated on the net amount (after discounts).          total = net + taxes
 * Taxes are treated as added on top of prices (tax-exclusive). Nothing is applied when nothing could be priced.
 *
 * Money is integer minor units in ONE currency. Percentages are basis points (1600 = 16.00%). Every rule's amount is
 * rounded half up to a whole minor unit on its own, and the total is the sum of the rounded amounts, so the lines
 * the customer sees always add up to the total exactly.
 *
 * Seasonal rules (season set)
 *   - percent: applies to the share of trip days that fall in the season (amount x seasonDays / tripDays);
 *   - fixed:   applies once if at least one trip day falls in the season.
 * Date-limited rules (valid from/to) are judged on the departure date.
 *
 * "Estimate" vs "quotation": everything produced here for a customer in the planner is an ESTIMATE. A final quotation is
 * created by staff (Part 08) and stored separately; the same engine can total it, with staff-entered adjustments.
 */
import Decimal from "decimal.js";

export const PRICE_GROUPS = ["accommodation", "transport", "meals", "services"] as const;
export type PriceGroup = (typeof PRICE_GROUPS)[number];
export type AdjustmentKind = "fee" | "surcharge" | "discount" | "tax";

export type Adjustment = {
  id: string;
  name: string;
  kind: AdjustmentKind;
  calc: "percent" | "fixed";
  /** Basis points, percent rules only. */
  percentBp: number | null;
  /** Minor units, fixed rules only. */
  amountMinor: number | null;
  /** Currency of a fixed amount. Fixed rules in another currency than the trip's are ignored (never mixed). */
  currency: string | null;
  per: "trip" | "person";
  appliesTo: PriceGroup[];
  seasonId: string | null;
  /** Promo code (discounts only). A rule with a code applies only when the customer enters it. */
  code: string | null;
  validFrom: string | null;
  validTo: string | null;
  sortOrder: number;
};

export type AdjustmentBasis = {
  calc: "percent" | "fixed";
  percentBp: number | null;
  per: "trip" | "person" | null;
  groups: PriceGroup[] | null;
  /** Set for seasonal percent rules: days of the trip inside the season, out of tripDays. */
  seasonDays: number | null;
  tripDays: number;
};

/** One line of the customer's estimate. amountMinor is always positive; the kind says whether it is added or taken off. */
export type AdjustmentLine = {
  id: string;
  name: string;
  kind: AdjustmentKind;
  amountMinor: number;
  basis: AdjustmentBasis;
  /** True when this line came from a promo code the customer entered. */
  fromCode: boolean;
};

export type PriceTotals = {
  baseSubtotalMinor: number;
  charges: AdjustmentLine[];
  discounts: AdjustmentLine[];
  taxes: AdjustmentLine[];
  chargesMinor: number;
  discountMinor: number;
  taxMinor: number;
  netBeforeTaxMinor: number;
  grandTotalMinor: number;
};

export type CodeStatus = "none" | "applied" | "invalid";

const SAFE = (n: number, what: string) => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Pricing overflow or invalid amount for ${what}`);
  return n;
};
const roundHalfUp = (d: Decimal) => d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

export const normalizeCode = (code: string | null | undefined): string => (code ?? "").trim().toLowerCase();

/**
 * Picks the rules that apply to a trip: active ones are passed in by the caller; here we check the dates and currency,
 * and decide about promo codes. A rule with a code applies only when that code was entered; an unknown, expired or
 * wrong-currency code reports "invalid" and applies nothing.
 */
export function selectAdjustments(
  all: readonly Adjustment[],
  ctx: { currency: string; departureDate: string; code?: string | null },
): { adjustments: Adjustment[]; codeStatus: CodeStatus } {
  const entered = normalizeCode(ctx.code);
  const eligible = all.filter((a) =>
    (a.validFrom === null || a.validFrom <= ctx.departureDate) &&
    (a.validTo === null || ctx.departureDate <= a.validTo) &&
    (a.calc === "percent" || a.currency === ctx.currency),
  );
  const automatic = eligible.filter((a) => a.code === null);
  const matched = entered ? eligible.filter((a) => a.code !== null && normalizeCode(a.code) === entered) : [];
  const ordered = [...automatic, ...matched].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { adjustments: ordered, codeStatus: !entered ? "none" : matched.length ? "applied" : "invalid" };
}

/** Number of trip days (departure..return inclusive) inside a season. */
export function seasonDaysInTrip(season: { startDate: string; endDate: string }, departureDate: string, returnDate: string): number {
  const from = season.startDate > departureDate ? season.startDate : departureDate;
  const to = season.endDate < returnDate ? season.endDate : returnDate;
  if (to < from) return 0;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function computeTotals(input: {
  groupSubtotals: Record<PriceGroup, number>;
  travellers: number;
  tripDays: number;
  /** Trip days inside the given season (0 if the season is unknown). */
  seasonDays: (seasonId: string) => number;
  adjustments: readonly Adjustment[];
}): PriceTotals {
  const { groupSubtotals, travellers, tripDays } = input;
  const base = SAFE(PRICE_GROUPS.reduce((n, g) => n + groupSubtotals[g], 0), "subtotal");
  const empty: PriceTotals = { baseSubtotalMinor: base, charges: [], discounts: [], taxes: [], chargesMinor: 0, discountMinor: 0, taxMinor: 0, netBeforeTaxMinor: base, grandTotalMinor: base };
  if (base === 0) return empty;

  const groupsBase = (a: Adjustment) => a.appliesTo.reduce((n, g) => n + groupSubtotals[g], 0);

  /** Amount of one rule on a given base, or 0 when the rule does not apply to this trip. */
  const amountOf = (a: Adjustment, percentBase: Decimal): { amount: number; seasonDays: number | null } => {
    const inSeason = a.seasonId ? input.seasonDays(a.seasonId) : null;
    if (inSeason === 0) return { amount: 0, seasonDays: 0 };
    if (a.calc === "fixed") {
      return { amount: SAFE((a.amountMinor ?? 0) * (a.per === "person" ? travellers : 1), a.name), seasonDays: null };
    }
    let d = percentBase.mul(a.percentBp ?? 0).div(10_000);
    if (inSeason !== null) d = d.mul(inSeason).div(tripDays);
    return { amount: SAFE(roundHalfUp(d), a.name), seasonDays: inSeason };
  };

  const line = (a: Adjustment, amount: number, seasonDays: number | null): AdjustmentLine => ({
    id: a.id, name: a.name, kind: a.kind, amountMinor: amount, fromCode: a.code !== null,
    basis: { calc: a.calc, percentBp: a.percentBp, per: a.calc === "fixed" ? a.per : null, groups: a.calc === "percent" ? a.appliesTo : null, seasonDays, tripDays },
  });

  // 2. fees and surcharges, on the group subtotals
  const charges: AdjustmentLine[] = [];
  for (const a of input.adjustments.filter((x) => x.kind === "fee" || x.kind === "surcharge")) {
    const { amount, seasonDays } = amountOf(a, new Decimal(groupsBase(a)));
    if (amount > 0) charges.push(line(a, amount, seasonDays));
  }
  const chargesMinor = charges.reduce((n, l) => n + l.amountMinor, 0);
  const gross = base + chargesMinor;

  // 3. discounts, on the group subtotals, capped so the total can never go below zero
  const discounts: AdjustmentLine[] = [];
  let remaining = gross;
  for (const a of input.adjustments.filter((x) => x.kind === "discount")) {
    const { amount, seasonDays } = amountOf(a, new Decimal(groupsBase(a)));
    const capped = Math.min(amount, remaining);
    if (capped > 0) { discounts.push(line(a, capped, seasonDays)); remaining -= capped; }
  }
  const discountMinor = discounts.reduce((n, l) => n + l.amountMinor, 0);
  const net = gross - discountMinor;

  // 4. taxes, on the net amount (restricted to the groups they apply to, in proportion)
  const taxes: AdjustmentLine[] = [];
  for (const a of input.adjustments.filter((x) => x.kind === "tax")) {
    const share = new Decimal(groupsBase(a)).div(base);
    const { amount, seasonDays } = amountOf(a, new Decimal(net).mul(share));
    if (amount > 0) taxes.push(line(a, amount, seasonDays));
  }
  const taxMinor = taxes.reduce((n, l) => n + l.amountMinor, 0);

  return {
    baseSubtotalMinor: base, charges, discounts, taxes, chargesMinor, discountMinor, taxMinor,
    netBeforeTaxMinor: net, grandTotalMinor: SAFE(net + taxMinor, "grand total"),
  };
}

/** Per-person amount, rounded half up to a whole minor unit. */
export function perPerson(totalMinor: number, travellers: number): number | null {
  return travellers > 0 ? roundHalfUp(new Decimal(totalMinor).div(travellers)) : null;
}

/** "16%" or "7.5%" from basis points. */
export function formatPercentBp(bp: number): string {
  const pct = new Decimal(bp).div(100);
  return `${pct.toDecimalPlaces(2).toString()}%`;
}

/** Plain-English explanation of how a line was worked out, for the estimate table. */
export function describeAdjustment(l: AdjustmentLine, groupLabel: Record<PriceGroup, string>): string {
  const b = l.basis;
  if (b.calc === "fixed") return b.per === "person" ? "Per traveller" : "Per trip";
  const on = b.groups && b.groups.length < PRICE_GROUPS.length ? ` on ${b.groups.map((g) => groupLabel[g].toLowerCase()).join(", ")}` : l.kind === "tax" ? "" : " on your trip";
  const season = b.seasonDays !== null ? ` · applies to ${b.seasonDays} of ${b.tripDays} days` : "";
  return `${formatPercentBp(b.percentBp ?? 0)}${on}${season}`;
}

/**
 * How the engine's totals map onto a final QUOTATION record (table `quotations`): subtotal includes fees and surcharges,
 * discount and tax are their own columns. Staff-created quotations (Part 08) total their lines with computeTotals and
 * store these numbers; the customer's estimate stays on the inquiry and its price snapshot, so the two never overwrite
 * each other.
 */
export function quotationAmounts(t: Pick<PriceTotals, "baseSubtotalMinor" | "chargesMinor" | "discountMinor" | "taxMinor" | "grandTotalMinor">) {
  return { subtotalMinor: t.baseSubtotalMinor + t.chargesMinor, discountMinor: t.discountMinor, taxMinor: t.taxMinor, totalMinor: t.grandTotalMinor };
}
