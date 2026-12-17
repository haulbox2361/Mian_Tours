import { formatDate, formatMoney } from "./format";
import { oneLine } from "./whatsapp";
import type { CustomTripMessageData, GroupBookingMessageData } from "./whatsapp-messages";

/** Label/value rows describing a request, shared by the e-mails so staff and customer read the same facts. */
export type SummaryRow = { label: string; value: string };
const people = (a: number, c: number) => `${a} adult${a === 1 ? "" : "s"}${c ? `, ${c} child${c === 1 ? "" : "ren"}` : ""}`;
const push = (rows: SummaryRow[], label: string, value: string | null | undefined) => { if (value && oneLine(value)) rows.push({ label, value: oneLine(value) }); };

export function customTripRows(d: CustomTripMessageData): SummaryRow[] {
  const rows: SummaryRow[] = [];
  push(rows, "Route", d.route.map(oneLine).filter(Boolean).join(" > "));
  push(rows, "Dates", `${formatDate(d.departureDate)} to ${formatDate(d.returnDate)}`);
  push(rows, "Travellers", people(d.adults, d.children));
  for (const s of d.stays) push(rows, `Stay in ${oneLine(s.destination)}`, `${s.hotel}${s.rooms.length ? ` (${s.rooms.join(", ")})` : ""}`);
  push(rows, "Transport", d.transport);
  push(rows, "Services", d.services.join(", "));
  push(rows, "Estimated total (not final)", d.estimateText);
  push(rows, "Discount code", d.discountCode);
  push(rows, "Requirements", d.specialRequirements);
  return rows;
}

export function groupBookingRows(d: GroupBookingMessageData): SummaryRow[] {
  const rows: SummaryRow[] = [];
  push(rows, "Tour", d.tourTitle);
  push(rows, "Destination", d.destination);
  push(rows, "Departing from", d.departureCity);
  push(rows, "Dates", `${formatDate(d.departureDate)} to ${formatDate(d.returnDate)}`);
  push(rows, "Travellers", `${people(d.adults, d.children)} (${d.adults + d.children} seat${d.adults + d.children === 1 ? "" : "s"})`);
  if (d.pricePerPerson) push(rows, "Price per person", formatMoney(d.pricePerPerson.amountMinor, d.pricePerPerson.currency));
  if (d.total) push(rows, "Estimated total (not final)", formatMoney(d.total.amountMinor, d.total.currency));
  push(rows, "Requirements", d.specialRequirements);
  return rows;
}
