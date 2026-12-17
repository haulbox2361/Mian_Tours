import { TOUR_TYPES } from "@/lib/tour-status";
import { minorToInput, type FieldDef, type FormValues } from "@/lib/admin-form";
import { titleCase } from "@/lib/format";

type Opt = { value: string; label: string };

export function tourFields(o: { destinations: Opt[]; cities: Opt[]; packages: Opt[]; currencies: Opt[]; isNew: boolean; slugLocked?: boolean }): FieldDef[] {
  return [
    { name: "title", label: "Tour title", type: "text", required: true, placeholder: "e.g. Hunza Valley Group Tour", wide: true, section: "Basics" },
    { name: "slug", label: "URL name", type: "text", required: !o.isNew, hint: o.slugLocked ? "Locked while the tour is published, so links never break." : o.isNew ? "Lowercase letters, numbers and hyphens. Leave empty to build it from the title and date." : "Lowercase letters, numbers and hyphens.", placeholder: "hunza-valley-group-tour-2026-07-10" },
    { name: "tourType", label: "Tour type", type: "select", required: true, options: TOUR_TYPES.map((t) => ({ value: t, label: titleCase(t) })) },
    { name: "destinationId", label: "Destination", type: "select", required: true, options: o.destinations },
    { name: "departureCityId", label: "Departs from", type: "select", required: true, options: o.cities },
    { name: "summary", label: "Short summary", type: "textarea", rows: 2, hint: "Shown on tour cards. Up to 500 characters." },
    { name: "description", label: "Full description", type: "textarea", rows: 6 },
    { name: "departureDate", label: "Departure date", type: "date", required: true, section: "Dates, seats and price" },
    { name: "returnDate", label: "Return date", type: "date", required: true },
    { name: "totalSeats", label: "Total seats", type: "number", required: true, hint: "Cannot go below the seats already confirmed." },
    { name: "pricePerPersonMinor", label: "Price per person", type: "money", required: true },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies },
    { name: "packageId", label: "Based on package (optional)", type: "select", options: o.packages },
    { name: "meetingPoint", label: "Meeting point", type: "text", section: "Trip details", wide: true },
    { name: "transportationSummary", label: "Transportation", type: "text", placeholder: "e.g. Private AC coach" },
    { name: "accommodationSummary", label: "Accommodation", type: "text", placeholder: "e.g. 3-star hotels, twin sharing" },
    { name: "included", label: "What is included", type: "lines", rows: 6 },
    { name: "excluded", label: "What is not included", type: "lines", rows: 6 },
    { name: "bookingTerms", label: "Booking terms", type: "textarea", rows: 4 },
    { name: "cancellationPolicy", label: "Cancellation policy", type: "textarea", rows: 4 },
    { name: "coverImageUrl", label: "Cover image link", type: "url", hint: "A full https:// link. Extra photos are added below once the tour is saved.", wide: true, section: "Website" },
    { name: "seoTitle", label: "Search title (optional)", type: "text" },
    { name: "seoDescription", label: "Search description (optional)", type: "text" },
    { name: "isFeatured", label: "Feature this tour on the homepage", type: "checkbox" },
  ];
}

export const tourDefaults: FormValues = { tourType: "group", currencyCode: "PKR", included: [], excluded: [], isFeatured: false };

type TourRow = {
  title: string; slug: string; tourType: string; destinationId: string; departureCityId: string; summary: string | null; description: string | null;
  departureDate: string; returnDate: string; totalSeats: number; pricePerPersonMinor: number; currencyCode: string; packageId: string | null;
  meetingPoint: string | null; transportationSummary: string | null; accommodationSummary: string | null; included: string[]; excluded: string[];
  bookingTerms: string | null; cancellationPolicy: string | null; coverImageUrl: string | null; seoTitle: string | null; seoDescription: string | null; isFeatured: boolean;
};
export const tourInitial = (t: TourRow): FormValues => ({
  title: t.title, slug: t.slug, tourType: t.tourType, destinationId: t.destinationId, departureCityId: t.departureCityId, summary: t.summary ?? "", description: t.description ?? "",
  departureDate: t.departureDate, returnDate: t.returnDate, totalSeats: String(t.totalSeats), pricePerPersonMinor: minorToInput(t.pricePerPersonMinor), currencyCode: t.currencyCode.trim(),
  packageId: t.packageId ?? "", meetingPoint: t.meetingPoint ?? "", transportationSummary: t.transportationSummary ?? "", accommodationSummary: t.accommodationSummary ?? "",
  included: t.included, excluded: t.excluded, bookingTerms: t.bookingTerms ?? "", cancellationPolicy: t.cancellationPolicy ?? "", coverImageUrl: t.coverImageUrl ?? "",
  seoTitle: t.seoTitle ?? "", seoDescription: t.seoDescription ?? "", isFeatured: t.isFeatured,
});

export const DUPLICATE_FIELDS: FieldDef[] = [
  { name: "departureDate", label: "New departure date", type: "date", required: true, hint: "The return date moves by the same number of days." },
  { name: "title", label: "New title (optional)", type: "text", hint: "Leave empty to keep the same title." },
];
