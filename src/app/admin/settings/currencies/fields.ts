import type { FieldDef } from "@/lib/admin-form";

export const currencyFields: FieldDef[] = [
  { name: "code", label: "Code", type: "text", required: true, placeholder: "USD" },
  { name: "name", label: "Name", type: "text", required: true, placeholder: "US Dollar" },
  { name: "symbol", label: "Symbol", type: "text", required: true, placeholder: "$" },
];
export const rateFields = (options: { value: string; label: string }[]): FieldDef[] => [
  { name: "currency", label: "Currency", type: "select", required: true, options },
  { name: "rate", label: "One unit is worth (in the home currency)", type: "text", required: true, placeholder: "278.50" },
];
