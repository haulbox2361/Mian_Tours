/** Display-only formatting. Calculations always use integer minor units (see pricing engine, Part 07). */

export function formatMoney(minor: number, currency = "PKR"): string {
  const value = minor / 100; // currencies launched so far use 2 decimal places
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Dates arrive as `YYYY-MM-DD`. Formatted in UTC so the day never shifts with server time zone. */
export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(d);
}

export function formatDateRange(startIso: string, endIso: string): string {
  if (startIso === endIso) return formatDate(startIso);
  const s = new Date(`${startIso}T00:00:00Z`);
  const e = new Date(`${endIso}T00:00:00Z`);
  if (s.getUTCFullYear() === e.getUTCFullYear()) {
    const left = formatDate(startIso, { day: "numeric", month: s.getUTCMonth() === e.getUTCMonth() ? undefined : "short" });
    return `${left} – ${formatDate(endIso)}`;
  }
  return `${formatDate(startIso)} – ${formatDate(endIso)}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Splits plain text from the admin into paragraphs on blank lines. */
export function paragraphs(text: string | null | undefined): string[] {
  return (text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

const RATE_SUFFIX: Record<string, string> = { per_day: "per day", per_trip: "per trip", per_km: "per km" };

/** Human label for a vehicle rate. Custom-quote vehicles never show a number. */
export function rateLabel(model: string, priceMinor: number | null, currency = "PKR"): string {
  if (model === "custom_quote" || priceMinor == null) return "Price on request";
  return `${formatMoney(priceMinor, currency)} ${RATE_SUFFIX[model] ?? ""}`.trim();
}

/** Customer-facing seat message. Never invents urgency: "Only N left" appears only for 5 or fewer real seats. */
export function seatsLabel(remaining: number, total: number): string {
  if (remaining <= 0) return "Fully booked";
  if (remaining <= 5) return `Only ${remaining} seat${remaining === 1 ? "" : "s"} left`;
  return `${remaining} of ${total} seats available`;
}

export function titleCase(s: string): string {
  return s.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
