/**
 * Pure helpers shared by the admin forms (browser) and the admin server actions: field definitions, decimal-safe money
 * and percent entry, and conversion of submitted FormData into the plain object a service validates with Zod.
 * Entered text is only converted here; every value is validated again on the server by the service's schema.
 */
import Decimal from "decimal.js";

export type FieldOption = { value: string; label: string };
export type FieldType = "text" | "textarea" | "number" | "money" | "percent" | "date" | "select" | "checkbox" | "checkboxes" | "lines" | "url" | "hidden";
export type FieldDef = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  options?: FieldOption[];
  rows?: number;
  /** Show this field only while another field has one of these values (a select, or a checkbox as "true"/"false"). */
  showWhen?: { field: string; in: string[] };
  /** Starts a new titled group of fields. */
  section?: string;
  /** Layout width on wide screens. */
  wide?: boolean;
};
export type FormValues = Record<string, string | string[] | boolean>;

/** "1,500.5" -> 150050 (minor units). Rejects negatives, more than 2 decimals, text and absurd sizes. Never uses floats. */
export function parseMoneyToMinor(input: string): number | null {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const minor = new Decimal(s).mul(100);
  return minor.lte(Number.MAX_SAFE_INTEGER) ? minor.toNumber() : null;
}
/** 150050 -> "1500.50", 150000 -> "1500". */
export function minorToInput(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return "";
  const d = new Decimal(minor).div(100);
  return d.isInteger() ? d.toFixed(0) : d.toFixed(2);
}
/** "16" or "7.5" -> 1600 / 750 basis points (0.01% steps). */
export function parsePercentToBp(input: string): number | null {
  const s = input.trim().replace(/%$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return new Decimal(s).mul(100).toNumber();
}
export const bpToInput = (bp: number | null | undefined): string => (bp === null || bp === undefined ? "" : new Decimal(bp).div(100).toString());

export const splitLines = (s: string): string[] => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/**
 * Converts submitted form data into the object a service expects. Optional empty fields become null.
 * Fields the form hid (showWhen not satisfied) are ignored, so a stale hidden value is never saved.
 */
export function formToRaw(fd: FormData, fields: readonly FieldDef[]): { raw: Record<string, unknown>; errors: Record<string, string[]> } {
  const raw: Record<string, unknown> = {};
  const errors: Record<string, string[]> = {};
  const visible = (f: FieldDef) => {
    if (!f.showWhen) return true;
    const other = fields.find((x) => x.name === f.showWhen!.field);
    const v = other?.type === "checkbox" ? (fd.get(other.name) !== null ? "true" : "false") : String(fd.get(f.showWhen.field) ?? "");
    return f.showWhen.in.includes(v);
  };
  for (const f of fields) {
    if (!visible(f)) continue;
    if (f.type === "checkbox") { raw[f.name] = fd.get(f.name) !== null; continue; }
    if (f.type === "checkboxes") { raw[f.name] = fd.getAll(f.name).map(String); continue; }
    const text = String(fd.get(f.name) ?? "").trim();
    if (f.type === "lines") { raw[f.name] = splitLines(String(fd.get(f.name) ?? "")); continue; }
    if (text === "") { raw[f.name] = f.required ? "" : null; if (f.required && (f.type === "number" || f.type === "money" || f.type === "percent")) raw[f.name] = null; continue; }
    if (f.type === "money") {
      const v = parseMoneyToMinor(text);
      if (v === null) { errors[f.name] = ["Enter an amount such as 1500 or 1500.50"]; continue; }
      raw[f.name] = v;
    } else if (f.type === "percent") {
      const v = parsePercentToBp(text);
      if (v === null) { errors[f.name] = ["Enter a percentage such as 16 or 7.5"]; continue; }
      raw[f.name] = v;
    } else if (f.type === "number") {
      if (!/^-?\d+$/.test(text)) { errors[f.name] = ["Enter a whole number"]; continue; }
      raw[f.name] = Number(text);
    } else raw[f.name] = text;
  }
  return { raw, errors };
}

/** Merges parse errors from the form with the service's per-field errors. */
export function mergeErrors(...sets: (Record<string, string[]> | undefined)[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of sets) for (const [k, v] of Object.entries(s ?? {})) out[k] = [...(out[k] ?? []), ...v];
  return out;
}

/** CSV with formula-injection protection: cells that could be read as formulas by a spreadsheet are prefixed with an apostrophe. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]): string => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
