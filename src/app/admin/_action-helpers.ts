import { AppError } from "@/lib/errors";
import { formToRaw, type FieldDef } from "@/lib/admin-form";

/** Turns submitted form data into the plain object a service validates. Entry errors (e.g. "abc" in a money box) become field errors. */
export function parseForm(fd: FormData, fields: readonly FieldDef[]): Record<string, unknown> {
  const { raw, errors } = formToRaw(fd, fields);
  if (Object.keys(errors).length) throw new AppError("Please check the highlighted fields.", "VALIDATION", errors);
  return raw;
}

/** An empty optional URL name means "keep / build one": drop it so the service decides. */
export function dropEmptySlug(raw: Record<string, unknown>): Record<string, unknown> {
  if (!raw.slug) { const { slug: _slug, ...rest } = raw; void _slug; return rest; }
  return raw;
}
