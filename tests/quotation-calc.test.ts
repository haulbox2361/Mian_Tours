import { describe, expect, it } from "vitest";
import { computeTotals } from "@/lib/pricing";
import { computeQuotation, quotationSendProblems, type QuoteLineInput } from "@/lib/quotation";

const item = (category: QuoteLineInput["category"], quantity: number, unitPriceMinor: number, description: string = category): QuoteLineInput => ({ category, description, quantity, unitPriceMinor });
const pct = (category: "fee" | "discount" | "tax", percentBp: number, description: string = category): QuoteLineInput => ({ category, description, quantity: 1, unitPriceMinor: 0, percentBp });

describe("computeQuotation", () => {
  it("multiplies quantity by unit price and sums the priced items", () => {
    const t = computeQuotation([item("accommodation", 3, 1_000_000), item("transport", 5, 2_500_000), item("meals", 12, 150_000)], "PKR");
    expect(t.lines.map((l) => l.totalMinor)).toEqual([3_000_000, 12_500_000, 1_800_000]);
    expect(t).toMatchObject({ pricedItemsMinor: 17_300_000, subtotalMinor: 17_300_000, discountMinor: 0, taxMinor: 0, totalMinor: 17_300_000 });
  });
  it("adds fixed fees, takes off discounts, then adds tax on the net amount", () => {
    const t = computeQuotation([item("accommodation", 1, 100_000), pct("tax", 1600, "GST"), item("fee", 1, 10_000, "Permit"), item("discount", 1, 20_000, "Loyal customer")], "PKR");
    // gross 110,000 - discount 20,000 = net 90,000; tax 16% of 90,000 = 14,400
    expect(t).toMatchObject({ subtotalMinor: 110_000, discountMinor: 20_000, taxMinor: 14_400, totalMinor: 104_400 });
    expect(t.lines.find((l) => l.description === "GST")!.totalMinor).toBe(14_400);
    expect(t.lines.find((l) => l.description === "Loyal customer")!.totalMinor).toBe(20_000);
  });
  it("works out percentage fees and discounts on the priced items", () => {
    const t = computeQuotation([item("accommodation", 1, 1_000_000), item("transport", 1, 500_000), pct("discount", 1000, "10% off"), pct("fee", 500, "Service fee")], "PKR");
    expect(t.lines.find((l) => l.description === "10% off")!.totalMinor).toBe(150_000);
    expect(t.lines.find((l) => l.description === "Service fee")!.totalMinor).toBe(75_000);
    expect(t.totalMinor).toBe(1_500_000 + 75_000 - 150_000);
  });
  it("rounds each percentage half up to a whole minor unit, and the lines add up to the total exactly", () => {
    const t = computeQuotation([item("services", 1, 333), pct("fee", 1250, "a"), pct("tax", 750, "b"), pct("discount", 333, "c")], "PKR");
    const byName = Object.fromEntries(t.lines.map((l) => [l.description, l.totalMinor]));
    expect(byName.a).toBe(42); // 41.625
    expect(t.totalMinor).toBe(t.pricedItemsMinor + byName.a - byName.c + byName.b);
    expect(Number.isInteger(t.totalMinor)).toBe(true);
  });
  it("never lets discounts take the total below zero", () => {
    const t = computeQuotation([item("services", 1, 50_000), item("discount", 1, 80_000, "Too generous")], "PKR");
    expect(t.discountMinor).toBe(50_000);
    expect(t.totalMinor).toBe(0);
    expect(t.lines[1].totalMinor).toBe(50_000);
  });
  it("gives the same totals as the customer-estimate engine for the same inputs (one set of rules)", () => {
    const lines = [item("accommodation", 2, 700_000), item("meals", 4, 120_000), pct("fee", 300), item("discount", 1, 25_000), pct("tax", 1600)];
    const q = computeQuotation(lines, "PKR");
    const e = computeTotals({
      groupSubtotals: { accommodation: 1_400_000, transport: 0, meals: 480_000, services: 0 }, travellers: 1, tripDays: 1, seasonDays: () => 0,
      adjustments: [
        { id: "0", name: "fee", kind: "fee", calc: "percent", percentBp: 300, amountMinor: null, currency: null, per: "trip", appliesTo: ["accommodation", "transport", "meals", "services"], seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: 0 },
        { id: "1", name: "d", kind: "discount", calc: "fixed", percentBp: null, amountMinor: 25_000, currency: "PKR", per: "trip", appliesTo: ["accommodation"], seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: 1 },
        { id: "2", name: "tax", kind: "tax", calc: "percent", percentBp: 1600, amountMinor: null, currency: null, per: "trip", appliesTo: ["accommodation", "transport", "meals", "services"], seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: 2 },
      ],
    });
    expect(q.totalMinor).toBe(e.grandTotalMinor);
    expect(q.taxMinor).toBe(e.taxMinor);
    expect(q.discountMinor).toBe(e.discountMinor);
  });
  it("ignores adjustments when nothing is priced, and handles an empty quotation", () => {
    expect(computeQuotation([], "PKR")).toMatchObject({ totalMinor: 0, subtotalMinor: 0 });
    const t = computeQuotation([item("fee", 1, 5_000)], "PKR");
    expect(t.totalMinor).toBe(0);
    expect(t.pricedItemsMinor).toBe(0);
  });
  it("rejects amounts too large to add up safely", () => {
    expect(() => computeQuotation([item("services", 10_000, Number.MAX_SAFE_INTEGER)], "PKR")).toThrow();
  });
  it("is decimal-safe for quantities and cents", () => {
    const t = computeQuotation([item("meals", 3, 1999)], "PKR");
    expect(t.totalMinor).toBe(5997);
  });
});

describe("quotationSendProblems", () => {
  const ok = computeQuotation([item("services", 1, 10_000)], "PKR");
  it("accepts a complete quotation", () => expect(quotationSendProblems(ok, "2031-01-10", "2031-01-01")).toEqual([]));
  it("lists what is missing", () => {
    expect(quotationSendProblems(computeQuotation([], "PKR"), null, "2031-01-01")).toEqual(expect.arrayContaining([expect.stringMatching(/priced item/), expect.stringMatching(/valid/), expect.stringMatching(/above zero/)]));
    expect(quotationSendProblems(ok, "2030-12-31", "2031-01-01")).toEqual([expect.stringMatching(/past/)]);
    expect(quotationSendProblems(computeQuotation([item("services", 1, 10_000), item("transport", 1, 0)], "PKR"), "2031-02-01", "2031-01-01")).toEqual([expect.stringMatching(/no price/)]);
  });
  it("allows today as the last valid day", () => expect(quotationSendProblems(ok, "2031-01-01", "2031-01-01")).toEqual([]));
});
