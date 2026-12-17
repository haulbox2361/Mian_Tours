import { minorToInput, type FieldDef, type FormValues } from "@/lib/admin-form";
import { titleCase } from "@/lib/format";
import { HOTEL_CATEGORIES } from "@/lib/catalog-enums";

type Opt = { value: string; label: string };

export function hotelFields(o: { destinations: Opt[] }): FieldDef[] {
  return [
    { name: "name", label: "Hotel name", type: "text", required: true, wide: true },
    { name: "destinationId", label: "Destination", type: "select", required: true, options: o.destinations },
    { name: "category", label: "Category", type: "select", required: true, options: HOTEL_CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
    { name: "starRating", label: "Star rating (optional)", type: "number", hint: "1 to 5" },
    { name: "slug", label: "URL name", type: "text", hint: "Leave empty to build it from the name." },
    { name: "address", label: "Address", type: "text", wide: true },
    { name: "description", label: "Description", type: "textarea", rows: 4 },
    { name: "amenities", label: "Amenities", type: "lines", rows: 5, hint: "One per line, e.g. Free Wi-Fi" },
    { name: "coverImageUrl", label: "Cover image link", type: "url", hint: "A full https:// link. More photos go below once the hotel is saved.", wide: true },
    { name: "sortOrder", label: "Order", type: "number", hint: "Lower numbers appear first." },
    { name: "isActive", label: "Shown to customers", type: "checkbox", hint: "Inactive hotels are hidden from the website and the trip planner." },
  ];
}
export const hotelDefaults = (destinationId?: string): FormValues => ({ destinationId: destinationId ?? "", category: "standard", amenities: [], sortOrder: "0", isActive: true });

type HotelRow = { name: string; destinationId: string; category: string; starRating: number | null; slug: string; address: string | null; description: string | null; amenities: string[]; coverImageUrl: string | null; sortOrder: number; isActive: boolean };
export const hotelInitial = (h: HotelRow): FormValues => ({
  name: h.name, destinationId: h.destinationId, category: h.category, starRating: h.starRating === null ? "" : String(h.starRating), slug: h.slug, address: h.address ?? "", description: h.description ?? "",
  amenities: h.amenities, coverImageUrl: h.coverImageUrl ?? "", sortOrder: String(h.sortOrder), isActive: h.isActive,
});

export const ROOM_FIELDS: FieldDef[] = [
  { name: "name", label: "Room type", type: "text", required: true, placeholder: "e.g. Deluxe double", wide: true },
  { name: "maxOccupancy", label: "Sleeps (guests)", type: "number", required: true },
  { name: "bedConfiguration", label: "Beds", type: "text", placeholder: "e.g. 1 king or 2 twin" },
  { name: "description", label: "Description", type: "textarea", rows: 2 },
  { name: "imageUrl", label: "Photo link (optional)", type: "url", wide: true },
  { name: "sortOrder", label: "Order", type: "number" },
  { name: "isAvailable", label: "Available to book", type: "checkbox", hint: "There is no automatic room inventory. Switch off to stop offering this room." },
];
export const roomDefaults: FormValues = { sortOrder: "0", isAvailable: true };
type RoomRow = { name: string; maxOccupancy: number; bedConfiguration: string | null; description: string | null; imageUrl: string | null; sortOrder: number; isAvailable: boolean };
export const roomInitial = (r: RoomRow): FormValues => ({
  name: r.name, maxOccupancy: String(r.maxOccupancy), bedConfiguration: r.bedConfiguration ?? "", description: r.description ?? "", imageUrl: r.imageUrl ?? "", sortOrder: String(r.sortOrder), isAvailable: r.isAvailable,
});

export function rateFields(o: { seasons: Opt[]; currencies: Opt[] }): FieldDef[] {
  return [
    { name: "seasonId", label: "Applies to", type: "select", options: o.seasons, hint: "Choose “None” for the base rate used outside any season." },
    { name: "priceMinor", label: "Price per night", type: "money", required: true },
    { name: "currencyCode", label: "Currency", type: "select", required: true, options: o.currencies },
  ];
}
export const rateDefaults = (currency = "PKR"): FormValues => ({ currencyCode: currency, priceMinor: "" });
export { minorToInput };
