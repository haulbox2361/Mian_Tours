// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PackageCard, TourCard } from "@/components/site/cards";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { FaqList } from "@/components/site/faq-list";
import { Hero } from "@/components/site/hero";
import { JsonLd } from "@/components/site/json-ld";
import { SiteFooter } from "@/components/site/site-footer";
import { SmartImage } from "@/components/site/smart-image";
import type { SiteSettings } from "@/server/public/settings";

afterEach(cleanup);

const none = { whatsappNumber: null, primaryPhone: null, businessEmail: null };
const settings = (over: Partial<SiteSettings> = {}) => ({ id: 1, companyName: "Mian Tours & Travels", defaultCurrency: "PKR", ...over }) as SiteSettings;

describe("ContactActions (never shows a contact method that is not configured)", () => {
  it("renders nothing when no details exist", () => {
    const { container } = render(<ContactActions settings={none} />);
    expect(hasContactMethod(none)).toBe(false);
    expect(container.querySelectorAll("a")).toHaveLength(0);
  });
  it("renders only the configured methods, with correct links", () => {
    render(<ContactActions settings={{ ...none, whatsappNumber: "0300 1234567", businessEmail: "a@b.test" }} whatsappMessage="Hi & bye" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" }).getAttribute("href")).toBe("https://wa.me/923001234567?text=Hi%20%26%20bye");
    expect(screen.getByRole("link", { name: "Email us" }).getAttribute("href")).toBe("mailto:a@b.test");
    expect(screen.queryByRole("link", { name: "Call us" })).toBeNull();
  });
  it("opens WhatsApp safely in a new tab", () => {
    render(<ContactActions settings={{ ...none, whatsappNumber: "+923001234567" }} />);
    const a = screen.getByRole("link", { name: "Chat on WhatsApp" });
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  });
  it("cleans phone numbers for tel: links", () => {
    render(<ContactActions settings={{ ...none, primaryPhone: "+92 (300) 123-4567" }} />);
    expect(screen.getByRole("link", { name: "Call us" }).getAttribute("href")).toBe("tel:+923001234567");
  });
});

const tour = {
  slug: "naran-june", title: "Naran Group Tour", destinationName: "Naran", departureCity: "Lahore", departureDate: "2027-06-12",
  returnDate: "2027-06-15", durationDays: 4, pricePerPersonMinor: 4_500_000, currencyCode: "PKR", status: "booking_open",
  coverImageUrl: null, transportationSummary: "Coaster", accommodationSummary: "3-star hotel",
  totalSeats: 20, seatsRemaining: 12, reservable: true,
};

describe("TourCard", () => {
  it("shows the information required by the spec and links to the detail page", () => {
    render(<TourCard t={tour} />);
    expect(screen.getByRole("heading", { name: "Naran Group Tour" })).toBeTruthy();
    expect(screen.getByText("Naran")).toBeTruthy();
    expect(screen.getByText("Lahore")).toBeTruthy();
    expect(screen.getByText("12 – 15 Jun 2027")).toBeTruthy();
    expect(screen.getByText("4 days")).toBeTruthy();
    expect(screen.getByText(/45,000/)).toBeTruthy();
    expect(screen.getByText("Coaster")).toBeTruthy();
    expect(screen.getByText("Booking Open")).toBeTruthy();
    expect(screen.getByRole("link", { name: /view details for naran group tour/i }).getAttribute("href")).toBe("/tours/naran-june");
  });
  it("shows seat availability and a Reserve Your Seat button that jumps to the reservation form", () => {
    render(<TourCard t={tour} />);
    expect(screen.getByText("12 of 20 seats available")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Seats booked" }).getAttribute("aria-valuenow")).toBe("8");
    expect(screen.getByRole("link", { name: /reserve your seat on naran group tour/i }).getAttribute("href")).toBe("/tours/naran-june#reserve");
  });
  it("urges only when few seats really remain, and offers no reserve button when full or closed", () => {
    const { rerender } = render(<TourCard t={{ ...tour, seatsRemaining: 3 }} />);
    expect(screen.getByText("Only 3 seats left")).toBeTruthy();
    rerender(<TourCard t={{ ...tour, seatsRemaining: 0, reservable: false, status: "fully_booked" }} />);
    expect(screen.getByText("Fully booked", { selector: "p" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /reserve your seat/i })).toBeNull();
    expect(screen.getByRole("link", { name: /view details/i })).toBeTruthy(); // details still reachable
  });
  it("hides optional rows when data is missing", () => {
    render(<TourCard t={{ ...tour, transportationSummary: null, accommodationSummary: null }} />);
    expect(screen.queryByText("Transport")).toBeNull();
    expect(screen.queryByText("Stay")).toBeNull();
  });
});

describe("PackageCard", () => {
  const base = { slug: "p", title: "Pkg", summary: null, durationDays: 4, durationNights: 3, startingPriceMinor: 1_200_000, currencyCode: "PKR", coverImageUrl: null, destinations: [{ name: "Naran" }, { name: "Kaghan" }] };
  it("shows route, duration and 'From' price", () => {
    render(<PackageCard p={base} />);
    expect(screen.getByText("Naran → Kaghan")).toBeTruthy();
    expect(screen.getByText("4 days / 3 nights")).toBeTruthy();
    expect(screen.getByText(/12,000/)).toBeTruthy();
    expect(screen.getByText("From")).toBeTruthy();
  });
  it("says 'Price on request' when no starting price is set (never shows 0)", () => {
    render(<PackageCard p={{ ...base, startingPriceMinor: null }} />);
    expect(screen.getByText("Price on request")).toBeTruthy();
    expect(screen.queryByText(/Rs\s?0/)).toBeNull();
  });
});

describe("SiteFooter", () => {
  it("shows only configured contact details and social links, and no empty headings", () => {
    render(<SiteFooter settings={settings()} legal={[]} />);
    expect(screen.queryByText("Contact")).toBeNull();
    expect(screen.queryByText("Facebook")).toBeNull();
    expect(screen.getByText(/All rights reserved/)).toBeTruthy();
  });
  it("renders details and legal links when present", () => {
    render(<SiteFooter settings={settings({ primaryPhone: "+92 300 1", businessEmail: "x@y.test", city: "Lahore", instagramUrl: "https://instagram.com/x" })} legal={[{ slug: "terms", label: "Terms and Conditions" }]} />);
    expect(screen.getByRole("link", { name: "x@y.test" }).getAttribute("href")).toBe("mailto:x@y.test");
    expect(screen.getByRole("link", { name: "Instagram" }).getAttribute("href")).toBe("https://instagram.com/x");
    expect(screen.getByRole("link", { name: "Terms and Conditions" }).getAttribute("href")).toBe("/legal/terms");
    expect(screen.getByText("Lahore")).toBeTruthy();
  });
});

describe("Hero", () => {
  it("uses the supplied headline and exposes both required buttons", () => {
    render(<Hero headline="Discover Pakistan, Your Way." description="Desc" />);
    expect(screen.getByRole("heading", { level: 1, name: "Discover Pakistan, Your Way." })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Plan Your Trip" }).getAttribute("href")).toBe("/plan-your-trip");
    expect(screen.getByRole("link", { name: "Explore Destinations" }).getAttribute("href")).toBe("/destinations");
  });
  it("shows the admin hero image when set (priority-loaded, decorative) and none otherwise", () => {
    const { container, rerender } = render(<Hero headline="H" description="D" />);
    expect(container.querySelector("img")).toBeNull();
    rerender(<Hero headline="H" description="D" imageUrl="https://cdn.example/hero.jpg" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://cdn.example/hero.jpg");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("loading")).toBe("eager");
  });
});

describe("SmartImage, FaqList, JsonLd", () => {
  it("falls back to a decorative placeholder and lazy-loads real images with alt text", () => {
    const { container, rerender } = render(<SmartImage alt="Hunza" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
    rerender(<SmartImage src="https://cdn.example/a.jpg" alt="Hunza" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("Hunza");
    expect(img.getAttribute("loading")).toBe("lazy");
  });
  it("FAQ uses native disclosure (keyboard accessible, closed by default)", () => {
    const { container } = render(<FaqList faqs={[{ id: "1", question: "Q1?", answer: "A1" }, { id: "2", question: "Q2?", answer: "A2" }]} />);
    const d = container.querySelectorAll("details");
    expect(d).toHaveLength(2);
    expect(Array.from(d).every((x) => !x.open)).toBe(true);
    expect(screen.getByText("Q1?").tagName).toBe("SUMMARY");
  });
  it("JsonLd escapes hostile admin text and skips null entries", () => {
    const { container } = render(<JsonLd data={[{ name: "</script><img src=x onerror=alert(1)>" }, null]} />);
    const scripts = container.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts).toHaveLength(1);
    expect(scripts[0].innerHTML).not.toContain("</script>");
    expect(JSON.parse(scripts[0].textContent!).name).toBe("</script><img src=x onerror=alert(1)>");
    expect(container.querySelector("img")).toBeNull();
  });
});
