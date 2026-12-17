import { formatDate, formatMoney } from "@/lib/format";
import { latestRate } from "@/server/public/rates";
import { getSiteSettings } from "@/server/public/settings";

/** A guide in the home currency under a foreign price. Shows nothing without a stored rate. */
export async function ApproxPrice({ minor, currency }: { minor: number; currency: string }) {
  const { defaultCurrency } = await getSiteSettings();
  if (currency === defaultCurrency) return null;
  const r = await latestRate(currency, defaultCurrency);
  if (!r) return null;
  return <span className="mt-1 block text-sm text-muted">About {formatMoney(Math.round(minor * r.rate), defaultCurrency)} at the rate of {formatDate(r.date)}. The price is charged in {currency}.</span>;
}
