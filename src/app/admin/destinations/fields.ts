import type { FieldDef, FormValues } from "@/lib/admin-form";

type Opt = { value: string; label: string };

export function destinationFields(o: { countries: Opt[]; regions: Opt[]; cities: Opt[]; slugLocked?: boolean }): FieldDef[] {
  return [
    { name: "name", label: "Destination name", type: "text", required: true, placeholder: "e.g. Hunza Valley", wide: true, section: "Basics" },
    { name: "slug", label: "URL name", type: "text", hint: o.slugLocked ? "Locked while published, so links never break." : "Lowercase letters, numbers and hyphens. Leave empty to build it from the name.", placeholder: "hunza-valley" },
    { name: "countryId", label: "Country", type: "select", required: true, options: o.countries },
    { name: "regionId", label: "Region (optional)", type: "select", options: o.regions },
    { name: "cityId", label: "Nearest city (optional)", type: "select", options: o.cities },
    { name: "summary", label: "Short summary", type: "textarea", rows: 2, hint: "Shown on destination cards. Up to 500 characters." },
    { name: "description", label: "Full description", type: "textarea", rows: 6 },
    { name: "attractions", label: "Main attractions", type: "lines", rows: 5, section: "Travel guide" },
    { name: "bestSeason", label: "Best time to visit", type: "text" },
    { name: "travelInfo", label: "Getting there and travel notes", type: "textarea", rows: 4 },
    { name: "coverImageUrl", label: "Cover image link", type: "url", hint: "A full https:// link. More photos go in the gallery below once the destination is saved.", wide: true, section: "Website" },
    { name: "seoTitle", label: "Search title (optional)", type: "text" },
    { name: "seoDescription", label: "Search description (optional)", type: "text" },
    { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers appear first." },
    { name: "isPublished", label: "Published on the website", type: "checkbox" },
    { name: "isFeatured", label: "Feature on the homepage", type: "checkbox" },
  ];
}

export const ACTIVITY_FIELDS: FieldDef[] = [
  { name: "name", label: "Activity name", type: "text", required: true, placeholder: "e.g. Rafting", wide: true },
  { name: "description", label: "Description", type: "textarea", rows: 2 },
  { name: "sortOrder", label: "Order", type: "number" },
  { name: "isAdventure", label: "Counts as an adventure activity", type: "checkbox" },
  { name: "isActive", label: "Shown on the website", type: "checkbox" },
];
export const activityDefaults: FormValues = { sortOrder: "0", isAdventure: false, isActive: true };

type DestRow = {
  name: string; slug: string; countryId: string; regionId: string | null; cityId: string | null; summary: string | null; description: string | null;
  attractions: string[]; bestSeason: string | null; travelInfo: string | null; coverImageUrl: string | null; seoTitle: string | null; seoDescription: string | null;
  sortOrder: number; isPublished: boolean; isFeatured: boolean;
};
export const destinationInitial = (d: DestRow): FormValues => ({
  name: d.name, slug: d.slug, countryId: d.countryId, regionId: d.regionId ?? "", cityId: d.cityId ?? "", summary: d.summary ?? "", description: d.description ?? "",
  attractions: d.attractions, bestSeason: d.bestSeason ?? "", travelInfo: d.travelInfo ?? "", coverImageUrl: d.coverImageUrl ?? "", seoTitle: d.seoTitle ?? "", seoDescription: d.seoDescription ?? "",
  sortOrder: String(d.sortOrder), isPublished: d.isPublished, isFeatured: d.isFeatured,
});
export const destinationDefaults = (countryId?: string): FormValues => ({ countryId: countryId ?? "", attractions: [], sortOrder: "0", isPublished: false, isFeatured: false });
