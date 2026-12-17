import { VEHICLE_TYPES } from "@/lib/catalog-enums";
import { minorToInput, type FieldDef, type FormValues } from "@/lib/admin-form";
import { titleCase } from "@/lib/format";

type Opt = { value: string; label: string };

export const VEHICLE_FIELDS: FieldDef[] = [
  { name: "name", label: "Vehicle name", type: "text", required: true, placeholder: "e.g. Toyota Hiace (14 seater)", wide: true },
  { name: "vehicleType", label: "Type", type: "select", required: true, options: VEHICLE_TYPES.map((t) => ({ value: t, label: titleCase(t) })) },
  { name: "passengerCapacity", label: "Passengers", type: "number", required: true },
  { name: "luggageCapacity", label: "Luggage bags (optional)", type: "number" },
  { name: "slug", label: "URL name", type: "text", hint: "Leave empty to build it from the name." },
  { name: "description", label: "Description", type: "textarea", rows: 3 },
  { name: "imageUrl", label: "Photo link", type: "url", hint: "A full https:// link.", wide: true },
  { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers appear first." },
  { name: "isAvailable", label: "Available right now", type: "checkbox", hint: "Switch off for a vehicle that is temporarily unavailable." },
  { name: "isActive", label: "Shown to customers", type: "checkbox" },
];
export const vehicleDefaults: FormValues = { vehicleType: "suv", sortOrder: "0", isAvailable: true, isActive: true };
type VehicleRow = { name: string; vehicleType: string; passengerCapacity: number; luggageCapacity: number | null; slug: string; description: string | null; imageUrl: string | null; sortOrder: number; isAvailable: boolean; isActive: boolean };
export const vehicleInitial = (v: VehicleRow): FormValues => ({
  name: v.name, vehicleType: v.vehicleType, passengerCapacity: String(v.passengerCapacity), luggageCapacity: v.luggageCapacity === null ? "" : String(v.luggageCapacity), slug: v.slug,
  description: v.description ?? "", imageUrl: v.imageUrl ?? "", sortOrder: String(v.sortOrder), isAvailable: v.isAvailable, isActive: v.isActive,
});

export function vehicleRateFields(o: { seasons: Opt[]; currencies: Opt[]; destinations: Opt[] }): FieldDef[] {
  return [
    { name: "pricingModel", label: "Priced", type: "select", required: true, options: [
      { value: "per_day", label: "Per day" }, { value: "per_trip", label: "Per trip" }, { value: "per_km", label: "Per kilometre" }, { value: "custom_quote", label: "Price on request (staff quote it)" }] },
    { name: "priceMinor", label: "Price", type: "money", required: true, showWhen: { field: "pricingModel", in: ["per_day", "per_trip", "per_km"] } },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies },
    { name: "seasonId", label: "Only in this season (optional)", type: "select", options: o.seasons },
    { name: "destinationId", label: "Only for this destination (optional)", type: "select", options: o.destinations },
    { name: "routeLabel", label: "Route label (optional)", type: "text", placeholder: "e.g. Islamabad to Hunza", wide: true },
    { name: "notes", label: "Notes (optional)", type: "textarea", rows: 2 },
  ];
}
export const vehicleRateDefaults = (currency = "PKR"): FormValues => ({ pricingModel: "per_day", currencyCode: currency });
type RateRow = { pricingModel: string; priceMinor: number | null; currencyCode: string; seasonId: string | null; destinationId: string | null; routeLabel: string | null; notes: string | null };
export const vehicleRateInitial = (r: RateRow): FormValues => ({
  pricingModel: r.pricingModel, priceMinor: minorToInput(r.priceMinor), currencyCode: r.currencyCode, seasonId: r.seasonId ?? "", destinationId: r.destinationId ?? "", routeLabel: r.routeLabel ?? "", notes: r.notes ?? "",
});
