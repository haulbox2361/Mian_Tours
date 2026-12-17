import { describe, expect, it } from "vitest";
import { INQUIRY_STATUSES, INQUIRY_TRANSITIONS, OPEN_INQUIRY_STATUSES, canTransitionInquiry, isOpenInquiry } from "@/lib/inquiry-status";
import { canonicalPlanKey, type PlannerCatalog, type TripPlan } from "@/lib/planner";
import { estimatePlan } from "@/lib/planner-estimate";
import {
  PRICE_GROUPS, computeTotals, describeAdjustment, formatPercentBp, perPerson, quotationAmounts, seasonDaysInTrip, selectAdjustments,
  type Adjustment, type PriceGroup,
} from "@/lib/pricing";

let n = 0;
const adj = (over: Partial<Adjustment> = {}): Adjustment => ({
  id: `a${++n}`, name: `Rule ${n}`, kind: "fee", calc: "percent", percentBp: 1000, amountMinor: null, currency: null, per: "trip",
  appliesTo: [...PRICE_GROUPS], seasonId: null, code: null, validFrom: null, validTo: null, sortOrder: 0, ...over,
});
const fixed = (over: Partial<Adjustment> = {}) => adj({ calc: "fixed", percentBp: null, amountMinor: 50_000, currency: "PKR", ...over });
const groups = (a = 0, t = 0, m = 0, s = 0): Record<PriceGroup, number> => ({ accommodation: a, transport: t, meals: m, services: s });
const totals = (g: Record<PriceGroup, number>, adjustments: Adjustment[], over: { travellers?: number; tripDays?: number; seasonDays?: (id: string) => number } = {}) =>
  computeTotals({ groupSubtotals: g, travellers: over.travellers ?? 2, tripDays: over.tripDays ?? 4, seasonDays: over.seasonDays ?? (() => 0), adjustments });
const amounts = (l: { amountMinor: number }[]) => l.map((x) => x.amountMinor);

describe("selectAdjustments", () => {
  const ctx = { currency: "PKR", departureDate: "2027-06-10" };
  it("applies automatic rules and never a promo-code rule without the code", () => {
    const auto = adj(); const promo = adj({ kind: "discount", code: "SAVE10" });
    const r = selectAdjustments([auto, promo], ctx);
    expect(r.adjustments).toEqual([auto]);
    expect(r.codeStatus).toBe("none");
  });
  it("applies a promo rule when its code is entered, ignoring case and spaces", () => {
    const promo = adj({ kind: "discount", code: "Save10" });
    for (const code of ["save10", "  SAVE10 ", "Save10"]) {
      const r = selectAdjustments([promo], { ...ctx, code });
      expect(r.adjustments).toEqual([promo]);
      expect(r.codeStatus).toBe("applied");
    }
  });
  it("reports an unknown code as invalid and applies nothing for it", () => {
    const auto = adj(); const promo = adj({ kind: "discount", code: "SAVE10" });
    const r = selectAdjustments([auto, promo], { ...ctx, code: "WRONG" });
    expect(r.codeStatus).toBe("invalid");
    expect(r.adjustments).toEqual([auto]);
  });
  it("a blank code is 'none', not 'invalid'", () => expect(selectAdjustments([], { ...ctx, code: "   " }).codeStatus).toBe("none"));
  it("rules outside their valid dates do not apply, and an expired code is invalid", () => {
    const promo = adj({ kind: "discount", code: "EARLY", validFrom: "2027-01-01", validTo: "2027-06-09" });
    expect(selectAdjustments([promo], { ...ctx, code: "EARLY" }).codeStatus).toBe("invalid");
    expect(selectAdjustments([promo], { ...ctx, departureDate: "2027-06-09", code: "EARLY" }).codeStatus).toBe("applied"); // inclusive
    expect(selectAdjustments([promo], { ...ctx, departureDate: "2026-12-31", code: "EARLY" }).codeStatus).toBe("invalid");
    const auto = adj({ validFrom: "2027-07-01" });
    expect(selectAdjustments([auto], ctx).adjustments).toEqual([]);
  });
  it("never mixes currencies: a fixed rule in another currency is ignored (percent rules have no currency)", () => {
    const usd = fixed({ currency: "USD" }); const pct = adj();
    expect(selectAdjustments([usd, pct], ctx).adjustments).toEqual([pct]);
    const promoUsd = fixed({ kind: "discount", code: "USDOFF", currency: "USD" });
    expect(selectAdjustments([promoUsd], { ...ctx, code: "USDOFF" }).codeStatus).toBe("invalid");
  });
  it("orders by sort order, then name", () => {
    const a = adj({ sortOrder: 2, name: "B" }), b = adj({ sortOrder: 1, name: "Z" }), c = adj({ sortOrder: 1, name: "A" });
    expect(selectAdjustments([a, b, c], ctx).adjustments.map((x) => x.name)).toEqual(["A", "Z", "B"]);
  });
});

describe("seasonDaysInTrip", () => {
  const season = { startDate: "2027-06-01", endDate: "2027-08-31" };
  it("counts trip days inside the season, inclusive at both ends", () => {
    expect(seasonDaysInTrip(season, "2027-05-31", "2027-06-02")).toBe(2);
    expect(seasonDaysInTrip(season, "2027-06-10", "2027-06-13")).toBe(4);
    expect(seasonDaysInTrip(season, "2027-08-31", "2027-09-02")).toBe(1);
    expect(seasonDaysInTrip(season, "2027-05-30", "2027-09-02")).toBe(92);
  });
  it("is 0 when the trip is entirely outside", () => {
    expect(seasonDaysInTrip(season, "2027-05-01", "2027-05-31")).toBe(0);
    expect(seasonDaysInTrip(season, "2027-09-01", "2027-09-05")).toBe(0);
  });
});

describe("computeTotals", () => {
  it("with no rules the total is the subtotal", () => {
    const t = totals(groups(600_000, 400_000, 50_000, 25_000), []);
    expect(t).toMatchObject({ baseSubtotalMinor: 1_075_000, chargesMinor: 0, discountMinor: 0, taxMinor: 0, grandTotalMinor: 1_075_000 });
  });
  it("a percent fee applies to every group by default", () => {
    const t = totals(groups(600_000, 400_000), [adj({ percentBp: 1000 })]);
    expect(amounts(t.charges)).toEqual([100_000]);
    expect(t.grandTotalMinor).toBe(1_100_000);
  });
  it("applies-to limits a percent rule to the chosen groups", () => {
    const t = totals(groups(600_000, 400_000), [adj({ percentBp: 1000, appliesTo: ["accommodation"] })]);
    expect(amounts(t.charges)).toEqual([60_000]);
  });
  it("fixed rules: once per trip, or once per traveller", () => {
    expect(amounts(totals(groups(1_000_000), [fixed({ amountMinor: 50_000 })], { travellers: 3 }).charges)).toEqual([50_000]);
    expect(amounts(totals(groups(1_000_000), [fixed({ amountMinor: 50_000, per: "person" })], { travellers: 3 }).charges)).toEqual([150_000]);
  });
  it("seasonal percent rules are prorated by the share of trip days in the season", () => {
    const rule = adj({ kind: "surcharge", percentBp: 1000, seasonId: "peak" });
    const t = totals(groups(1_000_000), [rule], { tripDays: 4, seasonDays: () => 2 });
    expect(amounts(t.charges)).toEqual([50_000]); // 10% of 1,000,000 x 2/4
    expect(t.charges[0].basis).toMatchObject({ seasonDays: 2, tripDays: 4 });
    expect(amounts(totals(groups(1_000_000), [rule], { tripDays: 4, seasonDays: () => 4 }).charges)).toEqual([100_000]);
  });
  it("a seasonal rule is skipped when no trip day is in its season; a fixed seasonal rule applies once if any day is", () => {
    const pct = adj({ kind: "surcharge", seasonId: "peak" });
    expect(totals(groups(1_000_000), [pct], { seasonDays: () => 0 }).charges).toEqual([]);
    const fx = fixed({ seasonId: "peak", amountMinor: 70_000 });
    expect(totals(groups(1_000_000), [fx], { seasonDays: () => 0 }).charges).toEqual([]);
    expect(amounts(totals(groups(1_000_000), [fx], { seasonDays: () => 1 }).charges)).toEqual([70_000]);
    expect(amounts(totals(groups(1_000_000), [fx], { seasonDays: () => 4 }).charges)).toEqual([70_000]);
  });

  it("discounts are calculated on the subtotal, not on fees, and come off after fees are added", () => {
    const t = totals(groups(1_000_000), [adj({ percentBp: 1000 }), adj({ kind: "discount", percentBp: 1000 })]);
    expect(amounts(t.charges)).toEqual([100_000]);
    expect(amounts(t.discounts)).toEqual([100_000]); // 10% of 1,000,000, not of 1,100,000
    expect(t.netBeforeTaxMinor).toBe(1_000_000);
  });
  it("a discount can never take the total below zero, and later discounts are skipped once it is used up", () => {
    const t = totals(groups(100_000), [fixed({ kind: "discount", amountMinor: 500_000 }), fixed({ kind: "discount", amountMinor: 10_000 })]);
    expect(amounts(t.discounts)).toEqual([100_000]);
    expect(t.grandTotalMinor).toBe(0);
  });
  it("taxes are calculated on the amount AFTER discounts and fees", () => {
    const t = totals(groups(1_000_000), [adj({ percentBp: 1000 }), adj({ kind: "discount", percentBp: 1000 }), adj({ kind: "tax", percentBp: 1600 })]);
    // gross 1,100,000 - discount 100,000 = net 1,000,000; tax 16% = 160,000
    expect(amounts(t.taxes)).toEqual([160_000]);
    expect(t.grandTotalMinor).toBe(1_160_000);
  });
  it("a tax limited to some groups is taken on that share of the net amount", () => {
    const t = totals(groups(600_000, 400_000), [adj({ kind: "discount", percentBp: 1000 }), adj({ kind: "tax", percentBp: 1000, appliesTo: ["accommodation"] })]);
    // net = 900,000; accommodation share 60% = 540,000; 10% = 54,000
    expect(amounts(t.taxes)).toEqual([54_000]);
    expect(t.grandTotalMinor).toBe(954_000);
  });
  it("a fixed tax is added as is", () => expect(amounts(totals(groups(1_000_000), [fixed({ kind: "tax", amountMinor: 25_000 })]).taxes)).toEqual([25_000]));
  it("rounds every rule half up to a whole minor unit on its own", () => {
    const t = totals(groups(1_010), [adj({ percentBp: 500 })]); // 5% of 1,010 = 50.5
    expect(amounts(t.charges)).toEqual([51]);
    expect(amounts(totals(groups(1_009), [adj({ percentBp: 500 })]).charges)).toEqual([50]); // 50.45
  });
  it("omits rules that round to zero", () => expect(totals(groups(10), [adj({ percentBp: 100 })]).charges).toEqual([])); // 1% of 10 = 0.1
  it("applies nothing when nothing could be priced, even fixed fees", () => {
    const t = totals(groups(), [fixed(), adj({ kind: "tax" }), fixed({ kind: "discount" })]);
    expect(t).toMatchObject({ baseSubtotalMinor: 0, chargesMinor: 0, discountMinor: 0, taxMinor: 0, grandTotalMinor: 0 });
  });
  it("refuses to overflow", () => expect(() => totals(groups(Number.MAX_SAFE_INTEGER), [adj({ percentBp: 10_000 })])).toThrow(/overflow/i));

  it("INVARIANT (500 random cases): the lines always add up exactly, nothing is negative, discounts never exceed what is owed", () => {
    let seed = 12345;
    const rnd = (max: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % (max + 1); };
    const kinds = ["fee", "surcharge", "discount", "tax"] as const;
    for (let i = 0; i < 500; i++) {
      const g = groups(rnd(5_000_000), rnd(5_000_000), rnd(500_000), rnd(500_000));
      const rules = Array.from({ length: rnd(6) }, () => {
        const calc = rnd(1) ? "percent" : "fixed";
        const base = calc === "percent" ? adj({ percentBp: 1 + rnd(2_500) }) : fixed({ amountMinor: 1 + rnd(900_000), per: rnd(1) ? "person" : "trip" });
        return { ...base, kind: kinds[rnd(3)], appliesTo: PRICE_GROUPS.filter(() => rnd(1) === 1).length ? PRICE_GROUPS.filter(() => rnd(1) === 1) : ["services" as const], seasonId: rnd(3) === 0 ? "s" : null, code: null } as Adjustment;
      }).map((r) => (r.kind === "discount" ? r : { ...r, code: null }));
      const t = totals(g, rules, { travellers: 1 + rnd(9), tripDays: 1 + rnd(14), seasonDays: () => rnd(3) });
      const sum = (l: { amountMinor: number }[]) => l.reduce((a, b) => a + b.amountMinor, 0);
      expect(t.grandTotalMinor).toBe(t.baseSubtotalMinor + sum(t.charges) - sum(t.discounts) + sum(t.taxes));
      expect(t.chargesMinor).toBe(sum(t.charges)); expect(t.discountMinor).toBe(sum(t.discounts)); expect(t.taxMinor).toBe(sum(t.taxes));
      expect(t.discountMinor).toBeLessThanOrEqual(t.baseSubtotalMinor + t.chargesMinor);
      expect(t.grandTotalMinor).toBeGreaterThanOrEqual(0);
      for (const l of [...t.charges, ...t.discounts, ...t.taxes]) { expect(Number.isInteger(l.amountMinor)).toBe(true); expect(l.amountMinor).toBeGreaterThan(0); }
    }
  });

  it("per person rounds half up; quotation amounts follow the table's columns and add up", () => {
    expect(perPerson(101, 2)).toBe(51);
    expect(perPerson(100, 3)).toBe(33);
    expect(perPerson(100, 0)).toBeNull();
    const t = totals(groups(1_000_000), [adj({ percentBp: 1000 }), adj({ kind: "discount", percentBp: 500 }), adj({ kind: "tax", percentBp: 1600 })]);
    const q = quotationAmounts(t);
    expect(q.subtotalMinor - q.discountMinor + q.taxMinor).toBe(q.totalMinor);
    expect(q).toEqual({ subtotalMinor: 1_100_000, discountMinor: 50_000, taxMinor: 168_000, totalMinor: 1_218_000 });
  });
  it("formats percentages and describes each line in plain English", () => {
    expect([formatPercentBp(1600), formatPercentBp(750), formatPercentBp(1), formatPercentBp(10_000)]).toEqual(["16%", "7.5%", "0.01%", "100%"]);
    const label = { accommodation: "Accommodation", transport: "Transportation", meals: "Meals", services: "Additional services" };
    const t = totals(groups(600_000, 400_000), [adj({ kind: "surcharge", percentBp: 1000, appliesTo: ["accommodation", "transport"], seasonId: "p" }), fixed({ per: "person" })], { tripDays: 4, seasonDays: () => 2 });
    expect(describeAdjustment(t.charges[0], label)).toBe("10% on accommodation, transportation · applies to 2 of 4 days");
    expect(describeAdjustment(t.charges[1], label)).toBe("Per traveller");
  });
});

describe("inquiry statuses (custom tours)", () => {
  it("has exactly the seven statuses of the specification", () => expect([...INQUIRY_STATUSES]).toEqual(["new_inquiry", "pending_review", "contacted", "quotation_sent", "confirmed", "cancelled", "completed"]));
  it("follows the allowed moves", () => {
    expect(canTransitionInquiry("new_inquiry", "pending_review")).toBe(true);
    expect(canTransitionInquiry("quotation_sent", "confirmed")).toBe(true);
    expect(canTransitionInquiry("confirmed", "completed")).toBe(true);
  });
  it("an inquiry can never be confirmed without a quotation having been sent", () => {
    for (const from of ["new_inquiry", "pending_review", "contacted"]) expect(canTransitionInquiry(from, "confirmed")).toBe(false);
  });
  it("cancelled and completed are final; nothing moves to itself or to an unknown status", () => {
    for (const to of INQUIRY_STATUSES) { expect(canTransitionInquiry("cancelled", to)).toBe(false); expect(canTransitionInquiry("completed", to)).toBe(false); }
    for (const s of INQUIRY_STATUSES) expect(canTransitionInquiry(s, s)).toBe(false);
    expect(canTransitionInquiry("new_inquiry", "nonsense")).toBe(false);
    expect(canTransitionInquiry("nonsense", "contacted")).toBe(false);
  });
  it("every open status can be cancelled, and every status is reachable from 'new_inquiry'", () => {
    for (const s of OPEN_INQUIRY_STATUSES) expect(INQUIRY_TRANSITIONS[s]).toContain("cancelled");
    const seen = new Set<string>(["new_inquiry"]);
    const queue = ["new_inquiry"];
    while (queue.length) for (const to of INQUIRY_TRANSITIONS[queue.shift() as keyof typeof INQUIRY_TRANSITIONS]) if (!seen.has(to)) { seen.add(to); queue.push(to); }
    expect([...seen].sort()).toEqual([...INQUIRY_STATUSES].sort());
  });
  it("knows which statuses are open", () => {
    expect(["new_inquiry", "pending_review", "contacted", "quotation_sent"].every(isOpenInquiry)).toBe(true);
    expect(["confirmed", "cancelled", "completed"].some(isOpenInquiry)).toBe(false);
  });
});

// ---- estimate integration (rules come in from outside; the plan decides the days) ----
const u = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
const ID = { city: u(1), dest: u(10), hotel: u(20), room: u(30), svc: u(50), season: u(60) };
const catalog: PlannerCatalog = {
  currency: "PKR", cities: [{ id: ID.city, name: "Lahore" }],
  destinations: [{ id: ID.dest, slug: "d", name: "Naran", summary: null, coverImageUrl: null, attractions: [] }],
  hotels: [{ id: ID.hotel, name: "Inn", destinationId: ID.dest, category: "standard", starRating: null, description: null, amenities: [], coverImageUrl: null, images: [],
    rooms: [{ id: ID.room, name: "Double", description: null, maxOccupancy: 2, bedConfiguration: null, imageUrl: null, rates: [{ seasonId: null, priceMinor: 1_000_000 }] }] }],
  vehicles: [], services: [{ id: ID.svc, name: "Breakfast", category: "breakfast", description: null, pricingUnit: "per_person", destinationId: null, rates: [{ seasonId: null, priceMinor: 80_000 }] }],
  seasons: [{ id: ID.season, name: "Summer", startDate: "2027-06-01", endDate: "2027-08-31", priority: 10 }],
};
const plan = (over: Partial<TripPlan> = {}): TripPlan => ({
  departureCity: ID.city, departureDate: "2027-05-31", returnDate: "2027-06-03", adults: 2, children: 0, stops: [{ destinationId: ID.dest, nights: 3 }],
  stays: [{ destinationId: ID.dest, hotelId: ID.hotel, rooms: [{ roomTypeId: ID.room, quantity: 1 }] }], vehicle: null, services: [], ...over,
});

describe("estimatePlan with pricing rules", () => {
  it("without rules nothing changes (Part 06 behaviour, estimate kind labelled)", () => {
    const e = estimatePlan(plan(), catalog);
    expect(e).toMatchObject({ priceKind: "estimate", engineVersion: "plan-estimate-2", baseSubtotalMinor: 3_000_000, grandTotalMinor: 3_000_000, codeStatus: "none", charges: [], discounts: [], taxes: [] });
  });
  it("applies fee, seasonal surcharge, discount and tax in the documented order, and the lines add up", () => {
    const rules = [
      fixed({ name: "Booking fee", kind: "fee", amountMinor: 20_000, per: "person" }),
      adj({ name: "Peak", kind: "surcharge", percentBp: 1000, appliesTo: ["accommodation"], seasonId: ID.season }),
      adj({ name: "Early bird", kind: "discount", percentBp: 500 }),
      adj({ name: "GST", kind: "tax", percentBp: 1600 }),
    ];
    const e = estimatePlan(plan(), catalog, { adjustments: rules });
    // base 3,000,000. fee 2 x 20,000 = 40,000. Peak: 10% x 3,000,000 x 3/4 days in season (Jun 1-3) = 225,000
    // gross 3,265,000. discount 5% of 3,000,000 = 150,000. net 3,115,000. tax 16% = 498,400.
    expect(e.charges.map((l) => [l.name, l.amountMinor])).toEqual([["Booking fee", 40_000], ["Peak", 225_000]]);
    expect(e.discounts.map((l) => l.amountMinor)).toEqual([150_000]);
    expect(e.taxes.map((l) => l.amountMinor)).toEqual([498_400]);
    expect(e.grandTotalMinor).toBe(3_613_400);
    expect(e.perPersonMinor).toBe(1_806_700);
    expect(e.baseSubtotalMinor + e.chargesMinor - e.discountMinor + e.taxMinor).toBe(e.grandTotalMinor);
  });
  it("a seasonal rule does not apply to a trip entirely outside its season", () => {
    const rules = [adj({ kind: "surcharge", seasonId: ID.season })];
    expect(estimatePlan(plan({ departureDate: "2027-09-10", returnDate: "2027-09-13" }), catalog, { adjustments: rules }).charges).toEqual([]);
  });
  it("a seasonal rule whose season is not on the website (inactive or hidden) does not apply", () => {
    expect(estimatePlan(plan(), catalog, { adjustments: [adj({ kind: "surcharge", seasonId: u(999) })] }).charges).toEqual([]);
  });
  it("a discount code applies only when entered, and reports its status", () => {
    const rules = [adj({ name: "Welcome", kind: "discount", percentBp: 1000, code: "WELCOME" })];
    expect(estimatePlan(plan(), catalog, { adjustments: rules }).discounts).toEqual([]);
    const ok = estimatePlan(plan(), catalog, { adjustments: rules, code: "welcome" });
    expect(ok.codeStatus).toBe("applied");
    expect(ok.discounts[0]).toMatchObject({ name: "Welcome", amountMinor: 300_000, fromCode: true });
    expect(ok.grandTotalMinor).toBe(2_700_000);
    const bad = estimatePlan(plan(), catalog, { adjustments: rules, code: "NOPE" });
    expect(bad.codeStatus).toBe("invalid");
    expect(bad.grandTotalMinor).toBe(3_000_000);
  });
  it("rules apply only to priced items: a to-be-quoted item is not taxed and an empty plan gets no fees", () => {
    const e = estimatePlan(plan({ stays: [] }), catalog, { adjustments: [fixed({ kind: "fee" }), adj({ kind: "tax" })] });
    expect(e.grandTotalMinor).toBe(0);
    expect(e.charges).toEqual([]);
  });
  it("meals and services are taxed through their own groups", () => {
    const e = estimatePlan(plan({ stays: [], services: [{ serviceId: ID.svc, quantity: 4 }] }), catalog, { adjustments: [adj({ kind: "fee", percentBp: 1000, appliesTo: ["meals"] }), adj({ kind: "fee", percentBp: 1000, appliesTo: ["services"] })] });
    expect(e.subtotals.meals).toBe(640_000);
    expect(e.charges.map((l) => l.amountMinor)).toEqual([64_000]); // only the meals rule has anything to apply to
  });
});

describe("canonicalPlanKey (duplicate detection)", () => {
  const base = plan({ adults: 3, services: [{ serviceId: u(51), quantity: 2 }, { serviceId: u(52), quantity: 1 }], stays: [{ destinationId: ID.dest, hotelId: ID.hotel, rooms: [{ roomTypeId: u(31), quantity: 1 }, { roomTypeId: u(32), quantity: 1 }] }] });
  it("is the same however the lists are ordered", () => {
    const shuffled = { ...base, services: [...base.services].reverse(), stays: [{ ...base.stays[0], rooms: [...base.stays[0].rooms].reverse() }] };
    expect(canonicalPlanKey(shuffled)).toBe(canonicalPlanKey(base));
  });
  it("changes when anything about the trip changes", () => {
    const k = canonicalPlanKey(base);
    expect(canonicalPlanKey({ ...base, adults: 4 })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, children: 1 })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, returnDate: "2027-06-04" })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, departureCity: u(2) })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, services: [base.services[0]] })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, vehicle: { vehicleId: u(40), pricingModel: "per_day", count: 1 } })).not.toBe(k);
    expect(canonicalPlanKey({ ...base, stops: [{ destinationId: ID.dest, nights: 2 }] })).not.toBe(k);
  });
});
