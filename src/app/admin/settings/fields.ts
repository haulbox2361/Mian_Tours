import type { FieldDef } from "@/lib/admin-form";

const f = (name: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ name, label, type: "text", ...extra });
const link = (name: string, label: string, extra: Partial<FieldDef> = {}) => f(name, label, { type: "url", placeholder: "https://", ...extra });

export const settingsFields: FieldDef[] = [
  f("companyName", "Company name", { required: true, section: "Company" }),
  f("tagline", "Tagline", { section: "Company" }),
  f("businessDescription", "Short description", { type: "textarea", section: "Company" }),
  f("aboutUs", "About us", { type: "textarea", rows: 6, section: "Company" }),
  f("logoUrl", "Logo address", { section: "Images", hint: "An https:// link to an image. Leave empty to show the company name." }),
  f("faviconUrl", "Favicon address", { section: "Images", hint: "The small browser tab icon, as an https:// link." }),
  f("heroImageUrl", "Homepage photo address", { section: "Images" }),
  f("primaryPhone", "Main phone", { section: "Contact" }),
  f("secondaryPhone", "Second phone", { section: "Contact" }),
  f("whatsappNumber", "WhatsApp number", { section: "Contact", hint: "With country code, e.g. +92…" }),
  f("businessEmail", "Email", { section: "Contact" }),
  f("officeAddress", "Office address", { section: "Contact", wide: true }),
  f("city", "City", { section: "Contact" }),
  f("country", "Country", { section: "Contact" }),
  f("workingHours", "Working hours", { section: "Contact" }),
  link("googleMapsUrl", "Google Maps link", { section: "Contact" }),
  f("homepageHeadline", "Homepage headline", { section: "Website text", wide: true }),
  f("homepageDescription", "Homepage introduction", { type: "textarea", section: "Website text" }),
  f("footerText", "Footer text", { type: "textarea", section: "Website text" }),
  link("facebookUrl", "Facebook", { section: "Social media" }),
  link("instagramUrl", "Instagram", { section: "Social media" }),
  link("tiktokUrl", "TikTok", { section: "Social media" }),
  link("youtubeUrl", "YouTube", { section: "Social media" }),
  f("emailNotificationsEnabled", "Send e-mail notifications", { type: "checkbox", section: "E-mail notifications", hint: "Needs e-mail delivery to be set up on the server (see the E-mail notifications page). Off: nothing is queued or sent." }),
  f("staffNotificationEmail", "Send new-request alerts to", { type: "text", section: "E-mail notifications", hint: "Leave empty to use the business email above. The system never invents an address." }),
  f("customerEmailConfirmations", "E-mail customers a receipt", { type: "checkbox", section: "E-mail notifications", hint: "Only for customers who gave an email address. It says the request is not yet a booking." }),
  f("almostFullThresholdPercent", "“Almost full” at (% of seats taken)", { type: "number", required: true, section: "Tours" }),
];
