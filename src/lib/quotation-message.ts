import { formatDate, formatMoney } from "./format";
import { whatsappLink } from "./whatsapp";

/**
 * The WhatsApp text staff send with a quotation. Built from stored numbers only. Opening WhatsApp never changes the
 * quotation or the inquiry: staff mark a quotation as sent themselves, after they have actually sent it.
 */
export function buildQuotationMessage(q: {
  companyName: string; customerName: string; reference: string; inquiryReference: string; currency: string;
  route: string | null; departureDate: string; returnDate: string; travellers: number;
  subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number; validUntil: string | null;
}): string {
  const m = (n: number) => formatMoney(n, q.currency);
  const lines = [
    `Hello ${q.customerName},`,
    `Here is your quotation ${q.reference} from ${q.companyName} for inquiry ${q.inquiryReference}.`,
    "",
    q.route ? `Trip: ${q.route}` : null,
    `Dates: ${formatDate(q.departureDate)} to ${formatDate(q.returnDate)} · ${q.travellers} traveller${q.travellers === 1 ? "" : "s"}`,
    "",
    `Subtotal: ${m(q.subtotalMinor)}`,
    q.discountMinor > 0 ? `Discount: -${m(q.discountMinor)}` : null,
    q.taxMinor > 0 ? `Tax: ${m(q.taxMinor)}` : null,
    `Total: ${m(q.totalMinor)}`,
    q.validUntil ? `Valid until ${formatDate(q.validUntil)}.` : null,
    "",
    "This is a quotation, not a confirmed booking. Please reply to confirm or to ask for changes.",
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

export const quotationWhatsappUrl = (customerWhatsappOrPhone: string | null | undefined, message: string) => whatsappLink(customerWhatsappOrPhone, message);
