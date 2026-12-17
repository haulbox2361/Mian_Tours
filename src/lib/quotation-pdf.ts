/**
 * Quotation PDF (Part 08, Stage 3). Pure: stored numbers in, PDF bytes out. Nothing is recalculated here, so the PDF
 * always shows exactly what was saved and what the customer is told on WhatsApp.
 *
 * Fonts: the standard PDF fonts only cover Western (WinAnsi) characters. Any character a font cannot draw (Urdu, Arabic,
 * emoji...) is shown as "?" instead of failing, and a line is never lost. A custom font is needed for those scripts.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { QUOTE_CATEGORIES, QUOTE_CATEGORY_LABEL, type QuoteCategory } from "./quotation";
import { formatDate } from "./format";

export type QuotationPdfLine = { category: string; description: string; quantity: number; unitPriceMinor: number; percentBp: number | null; totalMinor: number };
export type QuotationPdfInput = {
  company: { name: string; phone?: string | null; email?: string | null; address?: string | null };
  reference: string; inquiryReference: string; version: number; status: string;
  customerName: string; customerPhone?: string | null;
  route: string | null; departureDate: string; returnDate: string; travellers: number;
  currency: string;
  lines: QuotationPdfLine[];
  subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number;
  validUntil: string | null; notes: string | null;
};

/** "1234500" -> "PKR 12,345". The currency code is always written out, so it never depends on a font having a symbol. */
export function pdfMoney(minor: number, currency: string): string {
  const n = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
  return `${currency} ${n}`;
}

/** Replaces every character the font cannot draw with "?". Line breaks and tabs become spaces. */
export function pdfSafeText(text: string, font: Pick<PDFFont, "getCharacterSet">): string {
  const allowed = new Set(font.getCharacterSet());
  let out = "";
  for (const ch of text.replace(/[\r\n\t]+/g, " ")) {
    const cp = ch.codePointAt(0)!;
    out += cp === 0xa0 ? " " : allowed.has(cp) ? ch : "?";
  }
  return out;
}

/** Wraps text to a width. A single word that is too wide is broken so it can never run off the page. */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (font.widthOfTextAtSize(w, size) > maxWidth) {
        let cut = w.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > maxWidth) cut -= 1;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const test = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= maxWidth) line = test;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out.length ? out : [""];
}

const PAGE = { w: 595.28, h: 841.89, margin: 48 }; // A4 in points
const INK = rgb(0.13, 0.14, 0.16), MUTED = rgb(0.42, 0.44, 0.47), RULE = rgb(0.85, 0.86, 0.88), BRAND = rgb(0.06, 0.4, 0.34);
const STATUS_TEXT: Record<string, string> = { draft: "DRAFT - not yet sent to the customer", sent: "Sent", accepted: "Accepted by the customer", rejected: "Declined by the customer", expired: "Expired" };

export async function buildQuotationPdf(q: QuotationPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Quotation ${q.reference}`);
  doc.setProducer("Mian Tours & Travels");
  doc.setCreator("Mian Tours & Travels");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const t = (s: string, f: PDFFont = regular) => pdfSafeText(s, f);
  const money = (n: number) => pdfMoney(n, q.currency);
  const contentW = PAGE.w - PAGE.margin * 2;

  let page: PDFPage = doc.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - PAGE.margin;

  const text = (s: string, x: number, size = 10, f: PDFFont = regular, color = INK) => page.drawText(t(s, f), { x, y, size, font: f, color });
  const right = (s: string, xRight: number, size = 10, f: PDFFont = regular, color = INK) => {
    const safe = t(s, f);
    page.drawText(safe, { x: xRight - f.widthOfTextAtSize(safe, size), y, size, font: f, color });
  };
  const rule = (gap = 6) => { page.drawLine({ start: { x: PAGE.margin, y: y - gap }, end: { x: PAGE.w - PAGE.margin, y: y - gap }, thickness: 0.6, color: RULE }); y -= gap + 8; };
  const ensure = (needed: number, afterBreak?: () => void) => {
    if (y - needed >= PAGE.margin + 24) return;
    page = doc.addPage([PAGE.w, PAGE.h]);
    y = PAGE.h - PAGE.margin;
    afterBreak?.();
  };

  /* ---------------- header ---------------- */
  text(q.company.name, PAGE.margin, 18, bold, BRAND);
  right("QUOTATION", PAGE.w - PAGE.margin, 18, bold);
  y -= 16;
  const contact = [q.company.phone, q.company.email].filter(Boolean).join("  |  ");
  if (contact) { text(contact, PAGE.margin, 9, regular, MUTED); y -= 12; }
  if (q.company.address) for (const l of wrapText(t(q.company.address), regular, 9, contentW * 0.6)) { text(l, PAGE.margin, 9, regular, MUTED); y -= 12; }
  right(q.reference, PAGE.w - PAGE.margin, 11, bold);
  y -= 13;
  right(`Version ${q.version}  |  For inquiry ${q.inquiryReference}`, PAGE.w - PAGE.margin, 9, regular, MUTED);
  y -= 12;
  right(STATUS_TEXT[q.status] ?? q.status, PAGE.w - PAGE.margin, 9, q.status === "draft" ? bold : regular, q.status === "draft" ? rgb(0.7, 0.3, 0.05) : MUTED);
  y -= 8;
  rule();

  /* ---------------- customer and trip ---------------- */
  const detail = (label: string, value: string) => {
    const lines = wrapText(t(value), regular, 10, contentW - 110);
    ensure(lines.length * 13);
    text(label, PAGE.margin, 10, regular, MUTED);
    for (const l of lines) { text(l, PAGE.margin + 110, 10); y -= 13; }
  };
  detail("Prepared for", q.customerName + (q.customerPhone ? ` (${q.customerPhone})` : ""));
  if (q.route) detail("Trip", q.route);
  detail("Dates", `${formatDate(q.departureDate)} to ${formatDate(q.returnDate)}`);
  detail("Travellers", String(q.travellers));
  if (q.validUntil) detail("Valid until", formatDate(q.validUntil));
  y -= 4;
  rule(0);

  /* ---------------- line table ---------------- */
  const col = { desc: PAGE.margin, qty: PAGE.margin + contentW * 0.56, unit: PAGE.margin + contentW * 0.78, total: PAGE.w - PAGE.margin };
  const tableHead = () => {
    text("Item", col.desc, 9, bold, MUTED); right("Qty", col.qty + 30, 9, bold, MUTED); right("Unit price", col.unit + 30, 9, bold, MUTED); right("Amount", col.total, 9, bold, MUTED);
    y -= 6; rule(0);
  };
  tableHead();

  const sign = (cat: string) => (cat === "discount" ? -1 : 1);
  for (const cat of QUOTE_CATEGORIES as readonly QuoteCategory[]) {
    const group = q.lines.filter((l) => l.category === cat);
    if (!group.length) continue;
    ensure(40, tableHead);
    text(QUOTE_CATEGORY_LABEL[cat], col.desc, 10, bold, BRAND);
    y -= 14;
    for (const l of group) {
      const percent = l.percentBp !== null;
      const descLines = wrapText(t(percent ? `${l.description} (${l.percentBp! / 100}%)` : l.description), regular, 10, col.qty - col.desc - 8);
      ensure(descLines.length * 13 + 4, tableHead);
      const rowTop = y;
      for (const dl of descLines) { text(dl, col.desc, 10); y -= 13; }
      const after = y;
      y = rowTop;
      if (!percent) { right(String(l.quantity), col.qty + 30, 10); right(money(l.unitPriceMinor), col.unit + 30, 10); }
      right(`${sign(cat) < 0 ? "-" : ""}${money(l.totalMinor)}`, col.total, 10);
      y = after - 3;
    }
    y -= 4;
  }

  /* ---------------- totals ---------------- */
  ensure(110);
  rule(0);
  const totalRow = (label: string, amount: string, strong = false) => {
    ensure(20);
    const f = strong ? bold : regular, size = strong ? 12 : 10;
    right(label, col.unit + 30 - 20, size, f, strong ? INK : MUTED);
    right(amount, col.total, size, f);
    y -= strong ? 18 : 14;
  };
  totalRow("Subtotal", money(q.subtotalMinor));
  if (q.discountMinor > 0) totalRow("Discount", `-${money(q.discountMinor)}`);
  if (q.taxMinor > 0) totalRow("Tax", money(q.taxMinor));
  y -= 2;
  page.drawLine({ start: { x: col.unit - 40, y: y + 12 }, end: { x: col.total, y: y + 12 }, thickness: 0.8, color: INK });
  totalRow("Total", money(q.totalMinor), true);

  /* ---------------- notes and terms ---------------- */
  if (q.notes) {
    y -= 8;
    ensure(30);
    text("Notes", PAGE.margin, 10, bold); y -= 14;
    for (const l of wrapText(t(q.notes), regular, 10, contentW)) { ensure(14); text(l, PAGE.margin, 10); y -= 13; }
  }
  y -= 10;
  const terms = ["This is a quotation, not a confirmed booking. A booking is confirmed only after the company confirms it to you.", q.validUntil ? `Prices are valid until ${formatDate(q.validUntil)}.` : ""].filter(Boolean).join(" ");
  for (const l of wrapText(t(terms), regular, 9, contentW)) { ensure(13); text(l, PAGE.margin, 9, regular, MUTED); y -= 12; }

  /* ---------------- page numbers ---------------- */
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `${q.reference}  |  Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: PAGE.w / 2 - regular.widthOfTextAtSize(label, 8) / 2, y: 26, size: 8, font: regular, color: MUTED });
  });
  return doc.save();
}
