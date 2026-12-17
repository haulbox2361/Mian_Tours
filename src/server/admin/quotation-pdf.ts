import "server-only";
import { AppError } from "@/lib/errors";
import { buildQuotationPdf } from "@/lib/quotation-pdf";
import { getSiteSettings } from "../public/settings";
import { requirePermission, type Actor } from "./actor";
import { getQuotation, recordQuotationPdf } from "./quotations";

/** The PDF of a saved quotation, exactly as stored. Every download is written to the audit log. */
export async function getQuotationPdf(actor: Actor, id: string) {
  requirePermission(actor, "quotations:read");
  const d = await getQuotation(actor, id);
  if (!d) throw new AppError("Quotation not found.", "NOT_FOUND");
  const site = await getSiteSettings();
  const q = d.quotation, i = d.inquiry;
  const bytes = await buildQuotationPdf({
    company: { name: site.companyName, phone: site.primaryPhone, email: site.businessEmail, address: [site.officeAddress, site.city].filter(Boolean).join(", ") || null },
    reference: q.reference, inquiryReference: i.reference, version: q.version, status: q.status,
    customerName: d.customer.fullName, customerPhone: d.customer.phone,
    route: d.places.map((p) => p.destinationNameSnapshot).join(" → ") || null,
    departureDate: i.departureDate, returnDate: i.returnDate, travellers: i.adults + i.children, currency: q.currencyCode,
    lines: d.lines.map((l) => ({ category: l.category, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, percentBp: l.percentBp, totalMinor: l.totalMinor })),
    subtotalMinor: q.subtotalMinor, discountMinor: q.discountMinor, taxMinor: q.taxMinor, totalMinor: q.totalMinor, validUntil: q.validUntil, notes: q.notes,
  });
  await recordQuotationPdf(actor, id, q.reference);
  return { bytes, filename: `${q.reference}.pdf` };
}
