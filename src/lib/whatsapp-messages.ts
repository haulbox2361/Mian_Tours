import { formatDate, formatMoney, plural } from "./format";
import { fitWhatsappMessage, oneLine } from "./whatsapp";

/**
 * Every WhatsApp message the website and the admin area can prepare. All builders are pure and take plain data that
 * the server already stored (or, before submitting, that the server calculated), so a message never contains a number
 * typed or calculated in the browser. None of them says a booking is confirmed unless staff have confirmed it.
 */

type Money = { amountMinor: number; currency: string } | null;

const money = (m: Money) => (m ? formatMoney(m.amountMinor, m.currency) : null);
const people = (adults: number, children: number) =>
  `${adults} adult${adults === 1 ? "" : "s"}${children ? `, ${children} child${children === 1 ? "" : "ren"}` : ""}`;

const NOT_CONFIRMED = "This is a request, not a confirmed booking.";

// ---------------------------------------------------------------------------------------------------------------
// 1 and 3. Custom tour: an inquiry before it is saved, and a quotation request once it has a reference
// ---------------------------------------------------------------------------------------------------------------
export type CustomTripMessageData = {
  /** Present once the inquiry has been saved. */
  reference?: string | null;
  customerName?: string | null;
  route: string[]; // departure city first, then destinations in order
  departureDate: string; returnDate: string; // ISO dates
  adults: number; children: number;
  stays: { destination: string; hotel: string; rooms: string[] }[];
  transport: string | null;
  services: string[];
  /** Already formatted by the caller, e.g. "PKR 120,000 (plus items to be quoted)". Null when nothing could be priced. */
  estimateText?: string | null;
  discountCode?: string | null;
  specialRequirements?: string | null;
};

export type CustomTripMessageKind = "inquiry" | "quotation_request";

export function buildCustomTripMessage(d: CustomTripMessageData, kind: CustomTripMessageKind = "inquiry"): string {
  const saved = Boolean(d.reference);
  const opening =
    kind === "quotation_request" ? (saved ? "Hello, I would like to request a quotation for the custom trip I submitted on your website." : "Hello, I would like to request a quotation for this custom trip.")
    : saved ? "Hello, I have just sent a custom trip inquiry."
    : "Hello, I would like to plan this custom trip.";
  const lines: string[] = [opening];
  if (d.reference) lines.push(`Reference: ${oneLine(d.reference)}`);
  if (d.customerName && oneLine(d.customerName)) lines.push(`Name: ${oneLine(d.customerName)}`);
  lines.push(`Route: ${d.route.map(oneLine).filter(Boolean).join(" > ")}`);
  lines.push(`Dates: ${formatDate(d.departureDate)} to ${formatDate(d.returnDate)}`);
  lines.push(`Travellers: ${people(d.adults, d.children)}`);
  for (const s of d.stays) lines.push(`Stay in ${oneLine(s.destination)}: ${oneLine(s.hotel)}${s.rooms.length ? ` (${s.rooms.map(oneLine).join(", ")})` : ""}`);
  if (d.transport) lines.push(`Transport: ${oneLine(d.transport)}`);
  if (d.services.length) lines.push(`Services: ${d.services.map(oneLine).join(", ")}`);
  if (d.estimateText && oneLine(d.estimateText)) lines.push(`Estimated total (not final): ${oneLine(d.estimateText)}`);
  if (d.discountCode) lines.push(`Discount code: ${oneLine(d.discountCode)}`);
  if (d.specialRequirements && oneLine(d.specialRequirements)) lines.push(`Requirements: ${oneLine(d.specialRequirements)}`);
  return fitWhatsappMessage(lines, {
    closing: kind === "quotation_request" ? "Please send me a quotation and let me know what is available." : "Please confirm availability and a quotation.",
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Scheduled group tour: seat reservation request
// ---------------------------------------------------------------------------------------------------------------
export type GroupBookingMessageData = {
  reference: string; customerName?: string | null;
  tourTitle: string; destination?: string | null; departureCity?: string | null;
  departureDate: string; returnDate: string;
  adults: number; children: number;
  pricePerPerson: Money; total: Money;
  specialRequirements?: string | null;
};

export function buildGroupBookingMessage(d: GroupBookingMessageData): string {
  const lines: string[] = ["Hello, I have just sent a seat reservation request.", `Reference: ${oneLine(d.reference)}`];
  if (d.customerName && oneLine(d.customerName)) lines.push(`Name: ${oneLine(d.customerName)}`);
  lines.push(`Tour: ${oneLine(d.tourTitle)}`);
  if (d.destination) lines.push(`Destination: ${oneLine(d.destination)}`);
  if (d.departureCity) lines.push(`Departing from: ${oneLine(d.departureCity)}`);
  lines.push(`Dates: ${formatDate(d.departureDate)} to ${formatDate(d.returnDate)}`);
  lines.push(`Travellers: ${people(d.adults, d.children)} (${plural(d.adults + d.children, "seat")})`);
  const pp = money(d.pricePerPerson), total = money(d.total);
  if (pp) lines.push(`Price per person: ${pp}`);
  if (total) lines.push(`Estimated total (not final): ${total}`);
  if (d.specialRequirements && oneLine(d.specialRequirements)) lines.push(`Requirements: ${oneLine(d.specialRequirements)}`);
  return fitWhatsappMessage(lines, { closing: `${NOT_CONFIRMED} Please let me know how to secure my seats.` });
}

/** A question about a tour before reserving: no reference, no personal details. */
export function buildTourQuestionMessage(d: { tourTitle: string; departureDate: string; departureCity: string }): string {
  return fitWhatsappMessage([`Hello, I would like to ask about the tour "${oneLine(d.tourTitle)}" departing ${formatDate(d.departureDate)} from ${oneLine(d.departureCity)}.`]);
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Quotation request for a ready-made package
// ---------------------------------------------------------------------------------------------------------------
export type PackageQuotationMessageData = {
  packageTitle: string; durationDays: number; destinations: string[]; startingPrice: Money;
};

export function buildPackageQuotationMessage(d: PackageQuotationMessageData): string {
  const lines = [`Hello, I would like to request a quotation for the package "${oneLine(d.packageTitle)}".`, `Duration: ${plural(d.durationDays, "day")}`];
  if (d.destinations.length) lines.push(`Destinations: ${d.destinations.map(oneLine).join(", ")}`);
  const from = money(d.startingPrice);
  if (from) lines.push(`Listed from: ${from} per person`);
  return fitWhatsappMessage(lines, { closing: "My travel dates and number of travellers are: " });
}

// ---------------------------------------------------------------------------------------------------------------
// Staff to customer templates (the admin area opens these; staff press send themselves)
// ---------------------------------------------------------------------------------------------------------------
export type StaffMessageData = {
  companyName: string; customerName: string; reference: string;
  /** "trip inquiry" or "group tour reservation" */
  what: "trip inquiry" | "group tour reservation";
  tourTitle?: string | null;
  status: string;
};

export type StaffTemplateKey = "received" | "need_details" | "confirmed";
export const STAFF_TEMPLATE_LABEL: Record<StaffTemplateKey, string> = {
  received: "We received your request", need_details: "Ask for more details", confirmed: "Booking confirmed",
};

/** Which templates make sense right now. "Confirmed" is offered only once staff have actually confirmed the record. */
export function availableStaffTemplates(status: string): StaffTemplateKey[] {
  const open = !["cancelled", "completed"].includes(status);
  return [...(open ? (["received", "need_details"] as const) : []), ...(status === "confirmed" ? (["confirmed"] as const) : [])];
}

export function buildStaffMessage(key: StaffTemplateKey, d: StaffMessageData): string {
  const about = d.tourTitle ? `${d.what} ${oneLine(d.reference)} for ${oneLine(d.tourTitle)}` : `${d.what} ${oneLine(d.reference)}`;
  const hello = `Hello ${oneLine(d.customerName)}, this is ${oneLine(d.companyName)}.`;
  switch (key) {
    case "received":
      return fitWhatsappMessage([hello, `We have received your ${about} and our team is reviewing it.`], { closing: "We will get back to you shortly. This is not yet a confirmed booking." });
    case "need_details":
      return fitWhatsappMessage([hello, `About your ${about}: we need a few more details from you.`], { closing: "Could you please reply with your preferred dates, number of travellers and any special requirements?" });
    case "confirmed":
      return fitWhatsappMessage([hello, `Your ${about} is now confirmed.`], { closing: "Thank you for choosing us. Please reply here if you have any questions." });
  }
}
