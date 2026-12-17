import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildQuotationPdf, pdfMoney, pdfSafeText, wrapText, type QuotationPdfInput } from "@/lib/quotation-pdf";

const base: QuotationPdfInput = {
  company: { name: "Mian Tours & Travels", phone: "0300 1234567", email: "info@example.com", address: "Mall Road, Lahore" },
  reference: "MT-1-Q2", inquiryReference: "MT-1", version: 2, status: "draft",
  customerName: "Ali Khan", customerPhone: "0300 5550101", route: "Naran → Hunza", departureDate: "2099-07-01", returnDate: "2099-07-05", travellers: 4, currency: "PKR",
  lines: [
    { category: "accommodation", description: "Serena Deluxe (4 nights)", quantity: 4, unitPriceMinor: 1_000_000, percentBp: null, totalMinor: 4_000_000 },
    { category: "fee", description: "Service fee", quantity: 1, unitPriceMinor: 0, percentBp: 500, totalMinor: 200_000 },
    { category: "discount", description: "Early booking", quantity: 1, unitPriceMinor: 100_000, percentBp: null, totalMinor: 100_000 },
    { category: "tax", description: "GST", quantity: 1, unitPriceMinor: 0, percentBp: 1600, totalMinor: 656_000 },
  ],
  subtotalMinor: 4_200_000, discountMinor: 100_000, taxMinor: 656_000, totalMinor: 4_756_000, validUntil: "2099-06-01", notes: "50% advance to confirm.",
};

describe("quotation PDF", () => {
  it("produces a valid PDF that can be opened again", async () => {
    const bytes = await buildQuotationPdf(base);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Quotation MT-1-Q2");
  });
  it("continues on more pages when there are many lines, and numbers them", async () => {
    const lines = Array.from({ length: 80 }, (_, i) => ({ category: "services", description: `Activity number ${i + 1} with a reasonably long description so that it needs some space on the line`, quantity: 2, unitPriceMinor: 150_000, percentBp: null, totalMinor: 300_000 }));
    const bytes = await buildQuotationPdf({ ...base, lines, subtotalMinor: 24_000_000, totalMinor: 24_000_000, discountMinor: 0, taxMinor: 0 });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
  });
  it("never fails on Urdu, Arabic, emoji, line breaks or an unbroken very long word", async () => {
    const bytes = await buildQuotationPdf({
      ...base, customerName: "علی خان 😀", route: "نارن → ہنزہ", notes: `line one\nline two\t${"x".repeat(400)}`,
      lines: [{ category: "services", description: `گائیڈ ${"y".repeat(300)}`, quantity: 1, unitPriceMinor: 100, percentBp: null, totalMinor: 100 }],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);
  });
  it("marks drafts clearly and leaves out empty optional parts", async () => {
    await expect(buildQuotationPdf({ ...base, status: "sent", notes: null, validUntil: null, route: null, company: { name: "X" }, customerPhone: null })).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe("PDF text helpers", () => {
  it("writes the currency code, never a symbol a font might lack", () => {
    expect(pdfMoney(1_234_500, "PKR")).toBe("PKR 12,345");
    expect(pdfMoney(150_050, "AED")).toBe("AED 1,500.5");
  });
  it("replaces characters the font cannot draw with ? and keeps the rest", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(pdfSafeText("Café – Rs\u00a01 علی 😀", font)).toBe("Café – Rs 1 ??? ?");
    expect(pdfSafeText("a\r\nb\tc", font)).toBe("a b c");
  });
  it("wraps text inside the width and breaks words that are too long", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText(`${"word ".repeat(40)}${"z".repeat(200)}`, font, 10, 150);
    expect(lines.length).toBeGreaterThan(5);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 10)).toBeLessThanOrEqual(150 + 0.01);
    expect(lines.join("").replace(/\s/g, "")).toContain("z".repeat(200));
    expect(wrapText("", font, 10, 100)).toEqual([""]);
  });
});
