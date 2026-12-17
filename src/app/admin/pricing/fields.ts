import { PRICE_GROUPS } from "@/lib/pricing";
import { bpToInput, minorToInput, type FieldDef, type FormValues } from "@/lib/admin-form";
import { titleCase } from "@/lib/format";

type Opt = { value: string; label: string };

export function ruleFields(o: { currencies: Opt[]; seasons: Opt[] }): FieldDef[] {
  return [
    { name: "name", label: "Name shown to customers", type: "text", required: true, placeholder: "e.g. Peak season surcharge", wide: true },
    { name: "kind", label: "Type", type: "select", required: true, options: [
      { value: "fee", label: "Fee (added)" }, { value: "surcharge", label: "Seasonal surcharge (added)" },
      { value: "discount", label: "Discount (taken off)" }, { value: "tax", label: "Tax (added after discounts)" }] },
    { name: "calc", label: "Calculated as", type: "select", required: true, options: [{ value: "percent", label: "Percentage" }, { value: "fixed", label: "Fixed amount" }] },
    { name: "percentBp", label: "Percentage (%)", type: "percent", required: true, hint: "For example 16 or 7.5", showWhen: { field: "calc", in: ["percent"] } },
    { name: "amountMinor", label: "Amount", type: "money", required: true, hint: "In the currency chosen below", showWhen: { field: "calc", in: ["fixed"] } },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies, showWhen: { field: "calc", in: ["fixed"] } },
    { name: "per", label: "Charged", type: "select", required: true, options: [{ value: "trip", label: "Once per trip" }, { value: "person", label: "Per traveller" }], showWhen: { field: "calc", in: ["fixed"] } },
    { name: "appliesTo", label: "Calculated on", type: "checkboxes", options: PRICE_GROUPS.map((g) => ({ value: g, label: titleCase(g) })), hint: "Which price groups a percentage is worked out on.", section: "Where it applies" },
    { name: "seasonId", label: "Only for this season", type: "select", options: o.seasons, hint: "Applies to the trip days that fall inside the season." },
    { name: "validFrom", label: "Valid for departures from", type: "date" },
    { name: "validTo", label: "Valid for departures until", type: "date" },
    { name: "code", label: "Promo code", type: "text", hint: "Customers must enter it. Leave empty for an automatic discount.", placeholder: "e.g. SUMMER10", showWhen: { field: "kind", in: ["discount"] }, section: "Promo code" },
    { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers are applied first.", section: "Options" },
    { name: "isActive", label: "Active", type: "checkbox", hint: "Inactive rules are ignored by every estimate." },
  ];
}

export const SEASON_FIELDS: FieldDef[] = [
  { name: "name", label: "Season name", type: "text", required: true, placeholder: "e.g. Summer peak", wide: true },
  { name: "startDate", label: "Starts", type: "date", required: true },
  { name: "endDate", label: "Ends", type: "date", required: true },
  { name: "priority", label: "Priority", type: "number", hint: "When seasons overlap, the higher number wins." },
  { name: "isActive", label: "Active", type: "checkbox" },
];

type RuleRow = { name: string; kind: string; calc: string; percentBp: number | null; amountMinor: number | null; currencyCode: string | null; per: string; appliesTo: string[]; seasonId: string | null; code: string | null; validFrom: string | null; validTo: string | null; sortOrder: number; isActive: boolean };
export const ruleDefaults: FormValues = { kind: "fee", calc: "percent", per: "trip", appliesTo: [...PRICE_GROUPS], sortOrder: "0", isActive: true };
export const ruleInitial = (r: RuleRow): FormValues => ({
  name: r.name, kind: r.kind, calc: r.calc, percentBp: bpToInput(r.percentBp), amountMinor: minorToInput(r.amountMinor), currencyCode: r.currencyCode ?? "",
  per: r.per, appliesTo: r.appliesTo, seasonId: r.seasonId ?? "", code: r.code ?? "", validFrom: r.validFrom ?? "", validTo: r.validTo ?? "", sortOrder: String(r.sortOrder), isActive: r.isActive,
});
