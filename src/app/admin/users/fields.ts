import type { FieldDef } from "@/lib/admin-form";
import { ROLE_KEYS } from "@/lib/permissions";
import { titleCase } from "@/lib/format";

export const userFields: FieldDef[] = [
  { name: "fullName", label: "Full name", type: "text", required: true },
  { name: "email", label: "Email", type: "text", required: true, hint: "Used to sign in." },
  { name: "role", label: "Role", type: "select", required: true, options: ROLE_KEYS.map((k) => ({ value: k, label: titleCase(k) })) },
];
