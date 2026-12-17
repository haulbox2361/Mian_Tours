import { minorToInput, type FieldDef, type FormValues } from "@/lib/admin-form";

type Opt = { value: string; label: string };

export function packageFields(o: { currencies: Opt[]; slugLocked?: boolean }): FieldDef[] {
  return [
    { name: "title", label: "Package title", type: "text", required: true, placeholder: "e.g. 5-Day Hunza Escape", wide: true, section: "Basics" },
    { name: "slug", label: "URL name", type: "text", hint: o.slugLocked ? "Locked while published, so links never break." : "Lowercase letters, numbers and hyphens. Leave empty to build it from the title.", placeholder: "5-day-hunza-escape" },
    { name: "summary", label: "Short summary", type: "textarea", rows: 2, hint: "Shown on package cards. Up to 500 characters." },
    { name: "description", label: "Full description", type: "textarea", rows: 6 },
    { name: "durationDays", label: "Days", type: "number", required: true, section: "Length and price" },
    { name: "durationNights", label: "Nights", type: "number", required: true, hint: "Cannot be more than the days." },
    { name: "startingPriceMinor", label: "Starting price per person", type: "money", hint: "Leave empty to show “price on request”." },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies },
    { name: "included", label: "What is included", type: "lines", rows: 6, section: "Inclusions" },
    { name: "excluded", label: "What is not included", type: "lines", rows: 6 },
    { name: "coverImageUrl", label: "Cover image link", type: "url", hint: "A full https:// link.", wide: true, section: "Website" },
    { name: "seoTitle", label: "Search title (optional)", type: "text" },
    { name: "seoDescription", label: "Search description (optional)", type: "text" },
    { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers appear first." },
    { name: "isPublished", label: "Published on the website", type: "checkbox" },
    { name: "isFeatured", label: "Feature on the homepage", type: "checkbox" },
  ];
}

export const packageDefaults: FormValues = { durationDays: "3", durationNights: "2", currencyCode: "PKR", included: [], excluded: [], sortOrder: "0", isPublished: false, isFeatured: false };

type Row = {
  title: string; slug: string; summary: string | null; description: string | null; durationDays: number; durationNights: number; startingPriceMinor: number | null;
  currencyCode: string; included: string[]; excluded: string[]; coverImageUrl: string | null; seoTitle: string | null; seoDescription: string | null; sortOrder: number; isPublished: boolean; isFeatured: boolean;
};
export const packageInitial = (p: Row): FormValues => ({
  title: p.title, slug: p.slug, summary: p.summary ?? "", description: p.description ?? "", durationDays: String(p.durationDays), durationNights: String(p.durationNights),
  startingPriceMinor: minorToInput(p.startingPriceMinor), currencyCode: p.currencyCode.trim(), included: p.included, excluded: p.excluded, coverImageUrl: p.coverImageUrl ?? "",
  seoTitle: p.seoTitle ?? "", seoDescription: p.seoDescription ?? "", sortOrder: String(p.sortOrder), isPublished: p.isPublished, isFeatured: p.isFeatured,
});
