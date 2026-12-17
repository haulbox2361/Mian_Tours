import type { FieldDef } from "@/lib/admin-form";

export const regionFields: FieldDef[] = [{ name: "name", label: "Region name", type: "text", required: true }];
export const cityFields = (regions: { value: string; label: string }[]): FieldDef[] => [
  { name: "name", label: "City name", type: "text", required: true },
  { name: "regionId", label: "Region", type: "select", required: true, options: regions },
  { name: "isDepartureCity", label: "Trips can start here", type: "checkbox" },
];
