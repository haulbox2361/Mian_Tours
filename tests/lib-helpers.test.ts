import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDate, formatDateRange, formatMoney, paragraphs, plural } from "@/lib/format";
import {
  absoluteUrl, breadcrumbSchema, faqSchema, jsonLdString, organizationSchema, prune, siteUrl, tourSchema,
} from "@/lib/seo";
import { normalizeWhatsappNumber, whatsappLink } from "@/lib/whatsapp";

afterEach(() => vi.unstubAllEnvs());

describe("format", () => {
  it("formats PKR from minor units without trailing zeros", () => {
    expect(formatMoney(4_500_000, "PKR")).toMatch(/^(Rs|PKR)\s?45,000$/);
    expect(formatMoney(4_500_050, "PKR")).toMatch(/45,000\.5/);
    expect(formatMoney(0, "PKR")).toMatch(/0$/);
  });
  it("formats dates without shifting the day", () => {
    expect(formatDate("2027-06-12")).toBe("12 Jun 2027");
    expect(formatDate("2027-01-01")).toBe("1 Jan 2027");
    expect(formatDate("not-a-date")).toBe("not-a-date");
  });
  it("formats ranges within a month, across months and across years", () => {
    expect(formatDateRange("2027-06-12", "2027-06-15")).toBe("12 – 15 Jun 2027");
    expect(formatDateRange("2027-06-28", "2027-07-02")).toBe("28 Jun – 2 Jul 2027");
    expect(formatDateRange("2027-12-30", "2028-01-03")).toBe("30 Dec 2027 – 3 Jan 2028");
    expect(formatDateRange("2027-06-12", "2027-06-12")).toBe("12 Jun 2027");
  });
  it("pluralises and splits paragraphs", () => {
    expect(plural(1, "night")).toBe("1 night");
    expect(plural(3, "night")).toBe("3 nights");
    expect(paragraphs("a\n\nb\n  \n c ")).toEqual(["a", "b", "c"]);
    expect(paragraphs(null)).toEqual([]);
  });
});

describe("whatsapp", () => {
  it("normalises local, international and 00-prefixed numbers", () => {
    expect(normalizeWhatsappNumber("0300 1234567")).toBe("923001234567");
    expect(normalizeWhatsappNumber("+92 300 1234567")).toBe("923001234567");
    expect(normalizeWhatsappNumber("0092-300-1234567")).toBe("923001234567");
    expect(normalizeWhatsappNumber("+44 7700 900123")).toBe("447700900123");
  });
  it("returns null when there is no usable number (so the button is hidden, never faked)", () => {
    expect(normalizeWhatsappNumber(null)).toBeNull();
    expect(normalizeWhatsappNumber("")).toBeNull();
    expect(normalizeWhatsappNumber("abc")).toBeNull();
    expect(whatsappLink("", "hi")).toBeNull();
  });
  it("encodes the message", () => {
    const url = whatsappLink("+923001234567", "Hello & welcome? 100% sure\nline2")!;
    expect(url.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(url).not.toMatch(/ |\n|&welcome/);
    expect(decodeURIComponent(url.split("text=")[1])).toBe("Hello & welcome? 100% sure\nline2");
  });
});

describe("seo", () => {
  it("builds absolute URLs from NEXT_PUBLIC_SITE_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com/");
    expect(siteUrl()).toBe("https://example.com");
    expect(absoluteUrl("/tours/a")).toBe("https://example.com/tours/a");
    expect(absoluteUrl("https://cdn.x/y.jpg")).toBe("https://cdn.x/y.jpg");
    expect(absoluteUrl(null)).toBeUndefined();
  });
  it("escapes JSON-LD so it cannot break out of a script tag", () => {
    const s = jsonLdString({ name: "</script><script>alert(1)</script> & co" });
    expect(s).not.toContain("<");
    expect(s).not.toContain(">");
    expect(JSON.parse(s).name).toBe("</script><script>alert(1)</script> & co");
  });
  it("prune removes empty values recursively", () => {
    expect(prune({ a: 1, b: "", c: null, d: [], e: { f: undefined }, g: [{ h: "" }, { i: 2 }] })).toEqual({ a: 1, g: [{ i: 2 }] });
  });
  it("organization schema only includes details that exist (no invented contact data)", () => {
    const s = organizationSchema({ name: "Mian Tours & Travels", phone: null, email: "", address: null, social: [null, undefined] }) as Record<string, unknown>;
    expect(s.name).toBe("Mian Tours & Travels");
    for (const k of ["telephone", "email", "address", "sameAs", "logo"]) expect(s).not.toHaveProperty(k);
    const full = organizationSchema({ name: "X", phone: "+92", city: "Lahore", social: ["https://fb.com/x", null] }) as Record<string, unknown>;
    expect(full.telephone).toBe("+92");
    expect(full.sameAs).toEqual(["https://fb.com/x"]);
    expect((full.address as Record<string, string>).addressLocality).toBe("Lahore");
  });
  it("tour schema reports price in major units and availability", () => {
    const t = tourSchema({ name: "T", path: "/tours/t", departureDate: "2027-06-12", returnDate: "2027-06-15", priceMinor: 4_500_050, currency: "PKR", bookable: false }) as { offers: { price: string; priceCurrency: string; availability: string } };
    expect(t.offers.price).toBe("45000.50");
    expect(t.offers.priceCurrency).toBe("PKR");
    expect(t.offers.availability).toBe("https://schema.org/SoldOut");
  });
  it("breadcrumb positions start at 1; FAQ schema is null when there are no FAQs", () => {
    const b = breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Destinations", path: "/destinations" }]);
    expect(b.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(faqSchema([])).toBeNull();
    expect(faqSchema([{ question: "q", answer: "a" }])!.mainEntity).toHaveLength(1);
  });
});

import { rateLabel } from "@/lib/format";
describe("rateLabel", () => {
  it("labels each pricing model and never shows a number for custom quotes", () => {
    expect(rateLabel("per_day", 2_000_000)).toMatch(/20,000 per day$/);
    expect(rateLabel("per_trip", 5_000_000)).toMatch(/per trip$/);
    expect(rateLabel("per_km", 15_000)).toMatch(/per km$/);
    expect(rateLabel("custom_quote", null)).toBe("Price on request");
    expect(rateLabel("custom_quote", 999)).toBe("Price on request");
    expect(rateLabel("per_day", null)).toBe("Price on request");
  });
});
