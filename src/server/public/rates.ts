import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { exchangeRates } from "@/db/schema";

/** The newest stored rate from a currency into the home currency, or null. For display only, never for charging. */
export async function latestRate(from: string, to: string) {
  const [row] = await db.select({ rate: exchangeRates.rate, effectiveAt: exchangeRates.effectiveAt }).from(exchangeRates)
    .where(and(eq(exchangeRates.baseCurrency, from), eq(exchangeRates.quoteCurrency, to)))
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.createdAt)).limit(1);
  return row ? { rate: Number(row.rate), date: row.effectiveAt.toISOString().slice(0, 10) } : null;
}
