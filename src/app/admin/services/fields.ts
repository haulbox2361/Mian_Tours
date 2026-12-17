import { SERVICE_CATEGORIES, SERVICE_UNITS } from "@/lib/catalog-enums";
import type { FieldDef, FormValues } from "@/lib/admin-form";
import { titleCase } from "@/lib/format";

type Opt = { value: string; label: string };

export function serviceFields(o: { destinations: Opt[] }): FieldDef[] {
  return [
    { name: "name", label: "Service name", type: "text", required: true, placeholder: "e.g. Local guide", wide: true },
    { name: "category", label: "Category", type: "select", required: true, options: SERVICE_CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
    { name: "pricingUnit", label: "Charged", type: "select", required: true, options: SERVICE_UNITS.map((u) => ({ value: u, label: titleCase(u) })) },
    { name: "destinationId", label: "Only at this destination (optional)", type: "select", options: o.destinations },
    { name: "slug", label: "URL name", type: "text", hint: "Leave empty to build it from the name." },
    { name: "description", label: "Description", type: "textarea", rows: 3 },
    { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers appear first." },
    { name: "isActive", label: "Shown to customers", type: "checkbox" },
  ];
}
export const serviceDefaults: FormValues = { category: "other", pricingUnit: "per_person", sortOrder: "0", isActive: true };
type Row = { name: string; category: string; pricingUnit: string; destinationId: string | null; slug: string; description: string | null; sortOrder: number; isActive: boolean };
export const serviceInitial = (s: Row): FormValues => ({
  name: s.name, category: s.category, pricingUnit: s.pricingUnit, destinationId: s.destinationId ?? "", slug: s.slug, description: s.description ?? "", sortOrder: String(s.sortOrder), isActive: s.isActive,
});

export function serviceRateFields(o: { seasons: Opt[]; currencies: Opt[] }): FieldDef[] {
  return [
    { name: "seasonId", label: "Applies to", type: "select", options: o.seasons, hint: "Choose “None” for the base price." },
    { name: "priceMinor", label: "Price", type: "money", required: true },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies },
  ];
}
export const serviceRateDefaults = (currency = "PKR"): FormValues => ({ currencyCode: currency, priceMinor: "" });
