/**
 * Quotation maths (Part 08). A quotation is what staff finally offer a customer: priced items plus custom charges,
 * discounts and taxes that staff typed in. It is totalled by the SAME pricing engine as the customer's estimate
 * (src/lib/pricing.ts), so the two can never disagree about how fees, discounts and taxes combine, and it is stored
 * separately: it never overwrites the estimate the customer saw.
 *
 *   priced lines (accommodation, transport, meals, services) -> quantity x unit price, summed
 *   fee lines        added            (fixed amount, or a percentage of the priced lines)
 *   discount lines   taken off        (fixed or percentage; never below zero)
 *   tax lines        added after discounts (fixed, or a percentage of the net amount)
 *
 * Pure and deterministic. Used by the editor for a live preview and by the server, which always recalculates before saving.
 */
import { computeTotals, quotationAmounts, PRICE_GROUPS, type Adjustment, type PriceGroup } from "./pricing";

export const QUOTE_GROUP_CATEGORIES = PRICE_GROUPS;
export const QUOTE_ADJUSTMENT_CATEGORIES = ["fee", "discount", "tax"] as const;
export const QUOTE_CATEGORIES = [...QUOTE_GROUP_CATEGORIES, ...QUOTE_ADJUSTMENT_CATEGORIES] as const;
export type QuoteCategory = (typeof QUOTE_CATEGORIES)[number];

export const QUOTE_CATEGORY_LABEL: Record<QuoteCategory, string> = {
  accommodation: "Accommodation", transport: "Transportation", meals: "Meals", services: "Services & activities",
  fee: "Additional charge", discount: "Discount", tax: "Tax",
};

export type QuoteLineInput = {
  category: QuoteCategory;
  description: string;
  quantity: number;
  /** Minor units. Ignored for percentage lines. */
  unitPriceMinor: number;
  /** Basis points; only for fee, discount and tax lines. When set the line is a percentage line. */
  percentBp?: number | null;
};
export type QuoteLineComputed = QuoteLineInput & { totalMinor: number };
export type QuoteTotals = {
  lines: QuoteLineComputed[];
  /** Priced items plus charges: the amount before discounts and taxes. */
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  /** Sum of the priced item lines only. */
  pricedItemsMinor: number;
};

export const isAdjustmentCategory = (c: string): c is (typeof QUOTE_ADJUSTMENT_CATEGORIES)[number] => (QUOTE_ADJUSTMENT_CATEGORIES as readonly string[]).includes(c);
export const isGroupCategory = (c: string): c is PriceGroup => (PRICE_GROUPS as readonly string[]).includes(c);

const ALL_GROUPS: PriceGroup[] = [...PRICE_GROUPS];

export function computeQuotation(lines: readonly QuoteLineInput[], currency: string): QuoteTotals {
  const groups: Record<PriceGroup, number> = { accommodation: 0, transport: 0, meals: 0, services: 0 };
  const computed: QuoteLineComputed[] = lines.map((l) => ({ ...l, totalMinor: 0 }));
  const rules: Adjustment[] = [];

  computed.forEach((l, index) => {
    if (isGroupCategory(l.category)) {
      l.totalMinor = l.quantity * l.unitPriceMinor;
      if (!Number.isSafeInteger(l.totalMinor)) throw new Error("Amount too large");
      groups[l.category] += l.totalMinor;
      return;
    }
    const percent = l.percentBp != null;
    rules.push({
      id: String(index), name: l.description, kind: l.category as "fee" | "discount" | "tax", calc: percent ? "percent" : "fixed",
      percentBp: percent ? l.percentBp! : null, amountMinor: percent ? null : l.quantity * l.unitPriceMinor, currency: percent ? null : currency,
      per: "trip", appliesTo: ALL_GROUPS, seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: index,
    });
  });

  const pricedItemsMinor = ALL_GROUPS.reduce((n, g) => n + groups[g], 0);
  const t = computeTotals({ groupSubtotals: groups, travellers: 1, tripDays: 1, seasonDays: () => 0, adjustments: rules });
  // The engine reports what each rule contributed (discounts may be capped so the total never goes below zero).
  for (const line of [...t.charges, ...t.discounts, ...t.taxes]) computed[Number(line.id)].totalMinor = line.amountMinor;
  const a = quotationAmounts(t);
  return { lines: computed, subtotalMinor: a.subtotalMinor, discountMinor: a.discountMinor, taxMinor: a.taxMinor, totalMinor: a.totalMinor, pricedItemsMinor };
}

/** Issues that stop a quotation being sent to the customer (drafts may be incomplete). */
export function quotationSendProblems(totals: QuoteTotals, validUntil: string | null, today: string): string[] {
  const problems: string[] = [];
  if (totals.pricedItemsMinor <= 0) problems.push("Add at least one priced item.");
  if (totals.lines.some((l) => isGroupCategory(l.category) && l.unitPriceMinor === 0)) problems.push("Some items have no price yet. Enter a price or remove them.");
  if (!validUntil) problems.push("Set the date until which this quotation is valid.");
  else if (validUntil < today) problems.push("The validity date is in the past.");
  if (totals.totalMinor <= 0) problems.push("The total must be above zero.");
  return problems;
}
