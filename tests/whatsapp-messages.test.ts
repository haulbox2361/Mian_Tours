import { describe, expect, it } from "vitest";
import { renderEmail, escapeHtml } from "@/lib/email-templates";
import { customTripRows, groupBookingRows } from "@/lib/request-summary";
import { cleanWhatsappText, fitWhatsappMessage, oneLine, whatsappLink, MAX_ENCODED_MESSAGE_LENGTH } from "@/lib/whatsapp";
import {
  availableStaffTemplates, buildCustomTripMessage, buildGroupBookingMessage, buildPackageQuotationMessage, buildStaffMessage, buildTourQuestionMessage,
  type CustomTripMessageData, type GroupBookingMessageData,
} from "@/lib/whatsapp-messages";
import { getEmailConfig } from "@/server/notifications/config";

const trip: CustomTripMessageData = {
  reference: "MTT-C-2701-ABC234", customerName: "Ali Khan", route: ["Lahore", "Naran", "Hunza"], departureDate: "2027-06-10", returnDate: "2027-06-16",
  adults: 2, children: 1, stays: [{ destination: "Naran", hotel: "Naran Inn", rooms: ["1 x Family"] }], transport: "1 x SUV", services: ["Guide", "Breakfast"],
  estimateText: "PKR 500,000", discountCode: "SAVE5", specialRequirements: "Vegetarian meals",
};
const group: GroupBookingMessageData = {
  reference: "MTT-S-2701-XYZ234", customerName: "Sara", tourTitle: "Hunza Escape", destination: "Hunza", departureCity: "Lahore",
  departureDate: "2027-07-01", returnDate: "2027-07-07", adults: 2, children: 0, pricePerPerson: { amountMinor: 5_000_000, currency: "PKR" }, total: { amountMinor: 10_000_000, currency: "PKR" }, specialRequirements: null,
};

describe("link safety", () => {
  it("never throws on lone surrogates and strips control and bidi characters", () => {
    const evil = "Hi \uD83D there \u202Eevil\u0007\u0000 end";
    expect(() => whatsappLink("03001234567", evil)).not.toThrow();
    const clean = cleanWhatsappText(evil);
    expect(clean).not.toMatch(/[\u202E\u0007\u0000]/);
    expect(clean).toContain("\uFFFD");
  });
  it("keeps emoji and Urdu intact through encoding", () => {
    const msg = "Hello 😀 علی خان";
    const url = whatsappLink("+923001234567", msg)!;
    expect(decodeURIComponent(url.split("text=")[1])).toBe(msg);
  });
  it("flattens free text so it cannot fake extra lines", () => {
    expect(oneLine("Bob\nTotal: PKR 1")).toBe("Bob Total: PKR 1");
    const m = buildCustomTripMessage({ ...trip, specialRequirements: "x\nEstimated total (not final): PKR 1" });
    expect(m.split("\n").filter((l) => l.startsWith("Estimated total")).length).toBe(1);
  });
  it("shortens very long messages, keeps the closing line and stays within the limit", () => {
    const m = buildCustomTripMessage({ ...trip, specialRequirements: "word ".repeat(2000), services: Array.from({ length: 80 }, (_, i) => `Service ${i}`) });
    expect(encodeURIComponent(m).length).toBeLessThanOrEqual(MAX_ENCODED_MESSAGE_LENGTH);
    expect(m.endsWith("Please confirm availability and a quotation.")).toBe(true);
    expect(m).toContain("Message shortened");
    const one = fitWhatsappMessage(["😀".repeat(5000)], { closing: "Bye" });
    expect(encodeURIComponent(one).length).toBeLessThanOrEqual(MAX_ENCODED_MESSAGE_LENGTH);
    expect(() => encodeURIComponent(one)).not.toThrow();
  });
  it("returns no link without a valid number", () => {
    expect(whatsappLink(null, "x")).toBeNull();
    expect(whatsappLink("12", "x")).toBeNull();
  });
});

describe("message builders", () => {
  it("custom trip inquiry carries every required detail and never claims confirmation", () => {
    const m = buildCustomTripMessage(trip);
    for (const part of ["Reference: MTT-C-2701-ABC234", "Name: Ali Khan", "Route: Lahore > Naran > Hunza", "Travellers: 2 adults, 1 child", "Stay in Naran: Naran Inn (1 x Family)", "Transport: 1 x SUV", "Services: Guide, Breakfast", "Estimated total (not final): PKR 500,000", "Discount code: SAVE5", "Requirements: Vegetarian meals"]) expect(m).toContain(part);
    expect(m).toContain("just sent");
    expect(m).not.toMatch(/confirmed/i);
  });
  it("sounds different before saving, and as a quotation request", () => {
    expect(buildCustomTripMessage({ ...trip, reference: null })).toMatch(/would like to plan/);
    const q = buildCustomTripMessage(trip, "quotation_request");
    expect(q).toMatch(/request a quotation/);
    expect(q).toContain("Please send me a quotation");
  });
  it("group booking message has tour, dates, seats, price and the not-confirmed line", () => {
    const m = buildGroupBookingMessage(group).replace(/\u00a0/g, " ");
    for (const part of ["Reference: MTT-S-2701-XYZ234", "Tour: Hunza Escape", "Destination: Hunza", "Departing from: Lahore", "Travellers: 2 adults (2 seats)", "Price per person: Rs 50,000", "Estimated total (not final): Rs 100,000", "not a confirmed booking"]) expect(m).toContain(part);
    expect(m).not.toContain("Requirements");
  });
  it("tour question and package quotation messages", () => {
    expect(buildTourQuestionMessage({ tourTitle: 'Hunza "Escape"', departureDate: "2027-07-01", departureCity: "Lahore" })).toContain('Hunza "Escape"');
    const p = buildPackageQuotationMessage({ packageTitle: "Northern Pakistan", durationDays: 7, destinations: ["Naran", "Hunza"], startingPrice: null });
    expect(p).toContain("request a quotation for the package");
    expect(p).toContain("Destinations: Naran, Hunza");
    expect(p).not.toContain("Listed from");
    expect(buildPackageQuotationMessage({ packageTitle: "P", durationDays: 1, destinations: [], startingPrice: { amountMinor: 100_000, currency: "PKR" } }).replace(/\u00a0/g, " ")).toContain("Listed from: Rs 1,000");
  });
  it("staff templates: confirmed only once confirmed, none when closed", () => {
    expect(availableStaffTemplates("new_inquiry")).toEqual(["received", "need_details"]);
    expect(availableStaffTemplates("pending")).not.toContain("confirmed");
    expect(availableStaffTemplates("confirmed")).toEqual(["received", "need_details", "confirmed"]);
    expect(availableStaffTemplates("cancelled")).toEqual([]);
    expect(availableStaffTemplates("completed")).toEqual([]);
    const d = { companyName: "Mian Tours", customerName: "Ali", reference: "R1", what: "trip inquiry" as const, status: "new_inquiry" };
    expect(buildStaffMessage("received", d)).toContain("not yet a confirmed booking");
    expect(buildStaffMessage("confirmed", { ...d, what: "group tour reservation", tourTitle: "Hunza" })).toContain("group tour reservation R1 for Hunza is now confirmed");
  });
  it("summary rows leave out empty values", () => {
    const rows = customTripRows({ ...trip, specialRequirements: "  ", discountCode: null });
    expect(rows.map((r) => r.label)).not.toContain("Requirements");
    expect(rows.map((r) => r.label)).toContain("Stay in Naran");
    expect(groupBookingRows(group).find((r) => r.label === "Travellers")!.value).toBe("2 adults (2 seats)");
  });
});

describe("e-mail templates", () => {
  const payload = { companyName: "Mian <b>Tours</b>", reference: "MTT-C-1", customerName: "Eve\r\nBcc: spy@evil.test", rows: [{ label: "Requirements", value: '<script>alert(1)</script> & "x"' }], adminUrl: "javascript:alert(1)", contact: { phone: "0300", whatsapp: null, email: "" } };
  it("escapes markup and keeps header-breaking line breaks out of the subject", () => {
    for (const k of ["staff_new_inquiry", "customer_inquiry_received", "staff_new_group_booking", "customer_booking_received", "test_email"] as const) {
      const e = renderEmail(k, payload);
      expect(e.subject).not.toMatch(/[\r\n]/);
      expect(e.html).not.toContain("<script>");
      expect(e.html).not.toContain("<b>Tours");
    }
    const staff = renderEmail("staff_new_inquiry", payload);
    expect(staff.html).toContain("&lt;script&gt;");
    expect(staff.html).not.toContain("javascript:"); // unsafe link dropped
  });
  it("links to admin only with a safe address, and never calls a request confirmed", () => {
    const ok = renderEmail("staff_new_inquiry", { ...payload, adminUrl: "https://site.test/admin/inquiries/1" });
    expect(ok.html).toContain('href="https://site.test/admin/inquiries/1"');
    const c = renderEmail("customer_inquiry_received", payload);
    expect(c.text).toContain("not a confirmed booking");
    expect(c.text).toContain("phone 0300");
    expect(c.text).not.toContain("WhatsApp");
    expect(c.text).not.toContain("email ");
  });
  it("escapeHtml covers all five characters", () => { expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;"); });
});

describe("e-mail configuration", () => {
  it("is off by default and reports what is missing, never values", () => {
    expect(getEmailConfig({}).configured).toBe(false);
    const c = getEmailConfig({ EMAIL_PROVIDER: "smtp", SMTP_USER: "u" });
    expect(c.configured).toBe(false);
    if (!c.configured) expect(c.missing).toEqual(expect.arrayContaining(["SMTP_HOST", "EMAIL_FROM_ADDRESS", "SMTP_PASSWORD"]));
    const bad = getEmailConfig({ EMAIL_PROVIDER: "mailgun" });
    expect(bad.configured).toBe(false);
  });
  it("derives secure and TLS defaults from the port and rejects bad input", () => {
    const base = { EMAIL_PROVIDER: "smtp", SMTP_HOST: "h", EMAIL_FROM_ADDRESS: "a@b.co" };
    const a = getEmailConfig(base); expect(a.configured && a.port === 587 && a.requireTls && !a.secure).toBe(true);
    const b = getEmailConfig({ ...base, SMTP_PORT: "465" }); expect(b.configured && b.secure && !b.requireTls).toBe(true);
    expect(getEmailConfig({ ...base, SMTP_PORT: "abc" }).configured).toBe(false);
    expect(getEmailConfig({ ...base, EMAIL_FROM_ADDRESS: "not an email" }).configured).toBe(false);
  });
});
