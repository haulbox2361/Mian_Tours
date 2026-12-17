import type { FieldDef } from "@/lib/admin-form";

export const countryFields: FieldDef[] = [
  { name: "name", label: "Country name", type: "text", required: true },
  { name: "isoCode", label: "Two-letter code", type: "text", required: true, hint: "For example TR for Türkiye or AE for the United Arab Emirates." },
  { name: "isEnabled", label: "Enabled", type: "checkbox", hint: "Destinations in a disabled country are hidden from the website." },
];
