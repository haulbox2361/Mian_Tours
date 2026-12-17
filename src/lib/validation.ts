import { z } from "zod";
import { AppError } from "./errors";

/** Parse unknown input with a Zod schema or throw an AppError carrying per-field messages. */
export function parseInput<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  throw new AppError("Please check the highlighted fields.", "VALIDATION", fieldErrors);
}

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens only");

/** Normalise a phone number to digits only (international format without +). */
export function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  // A leading single 0 is a Pakistani number written locally: 0300 1234567 is +92 300 1234567.
  else if (/^0\d{9,10}$/.test(digits)) digits = `92${digits.slice(1)}`;
  return digits.replace(/^920(?=3\d{9}$)/, "92"); // "+92 0300..." is a common slip
}

export const phoneSchema = z
  .string()
  .trim()
  .refine((v) => {
    const d = normalizePhone(v);
    return d.length >= 8 && d.length <= 15;
  }, "Enter a valid phone number");
