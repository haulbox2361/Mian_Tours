import "server-only";
import { eq, like, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { currencies, seasons } from "@/db/schema";
import { AppError } from "@/lib/errors";
import type { Executor } from "../audit";
import { pickFreeSlug, slugify } from "./_shared";

/** Slug for a new record: the one staff typed (checked by the unique index), or one made from the name. */
export async function slugFor(ex: Executor, table: PgTable, column: PgColumn, typed: string | null | undefined, name: string): Promise<string> {
  if (typed) return typed;
  const base = slugify(name);
  const rows = (await ex.select({ slug: sql<string>`${column}` }).from(table).where(like(column, `${base}%`) as SQL)) as { slug: string }[];
  return pickFreeSlug(base, rows.map((r) => r.slug));
}

export async function assertCurrencyEnabled(code: string | null | undefined, field = "currencyCode") {
  if (!code) return;
  const [c] = await db.select({ ok: currencies.isActive }).from(currencies).where(eq(currencies.code, code)).limit(1);
  if (!c?.ok) throw new AppError("This currency is not enabled.", "VALIDATION", { [field]: ["Currency not enabled"] });
}

export async function assertSeasonExists(id: string | null | undefined) {
  if (!id) return;
  const [s] = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, id)).limit(1);
  if (!s) throw new AppError("Season not found.", "VALIDATION", { seasonId: ["Unknown season"] });
}

