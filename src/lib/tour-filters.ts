import { TOUR_TYPES } from "./tour-status";

export const DURATION_BANDS = [
  { value: "1-3", label: "1–3 days", minDays: 1, maxDays: 3 },
  { value: "4-7", label: "4–7 days", minDays: 4, maxDays: 7 },
  { value: "8+", label: "8 days or more", minDays: 8, maxDays: undefined },
] as const;

export type TourSearch = {
  destinationSlug?: string; departureCityId?: string; from?: string; to?: string;
  maxPriceMinor?: number; minDays?: number; maxDays?: number; tourType?: string;
};

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const isDate = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(s); // rejects 2027-02-31 style dates too
};

/** Reads filters from the URL. Anything invalid is ignored rather than breaking the page. */
export function parseTourSearch(raw: Raw): { filters: TourSearch; values: Record<string, string>; active: boolean } {
  const f: TourSearch = {};
  const values: Record<string, string> = {};
  const dest = first(raw.destination);
  if (dest && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(dest) && dest.length <= 80) { f.destinationSlug = dest; values.destination = dest; }
  const city = first(raw.city);
  if (city && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(city)) { f.departureCityId = city; values.city = city; }
  const from = first(raw.from), to = first(raw.to);
  if (isDate(from)) { f.from = from; values.from = from!; }
  if (isDate(to) && (!f.from || to! >= f.from)) { f.to = to; values.to = to!; }
  const price = first(raw.maxPrice);
  if (price && /^\d{1,9}(\.\d{1,2})?$/.test(price) && Number(price) > 0) { f.maxPriceMinor = Math.round(Number(price) * 100); values.maxPrice = price; }
  const band = DURATION_BANDS.find((b) => b.value === first(raw.duration));
  if (band) { f.minDays = band.minDays; f.maxDays = band.maxDays; values.duration = band.value; }
  const type = first(raw.type);
  if (type && (TOUR_TYPES as readonly string[]).includes(type)) { f.tourType = type; values.type = type; }
  return { filters: f, values, active: Object.keys(values).length > 0 };
}
