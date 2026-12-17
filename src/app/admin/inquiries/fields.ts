import type { FieldDef } from "@/lib/admin-form";

export const STATUS_FIELDS: FieldDef[] = [
  { name: "status", label: "Change status to", type: "select", required: true },
  { name: "note", label: "Internal note (optional)", type: "textarea", rows: 3, hint: "Only staff can see notes." },
];
export const NOTE_FIELDS: FieldDef[] = [{ name: "note", label: "Add an internal note", type: "textarea", rows: 3, required: true, hint: "Only staff can see notes. Customers never do." }];
