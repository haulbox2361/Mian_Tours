import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApproxPrice } from "@/components/site/approx-price";
import { formatDate, formatMoney } from "@/lib/format";
import { getInternationalPage } from "@/server/public/international";

export const metadata: Metadata = { title: "International Tours", description: "International destinations and upcoming group departures.", alternates: { canonical: "/international" } };

const card = "block rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brand";

export default async function InternationalPage() {
  const data = await getInternationalPage();
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">International Tours</h1>
      {data.countries.length === 0 && <p className="mt-4 text-muted">New international destinations are being prepared. <Link href="/contact" className="text-brand underline">Contact us</Link> to ask about a trip abroad.</p>}
      {data.tours.length > 0 && (
        <section aria-labelledby="dep-h" className="mt-10">
          <h2 id="dep-h" className="mb-4 text-xl font-semibold">Upcoming departures</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.tours.map((t) => (
              <li key={t.id}><Link href={`/tours/${t.slug}`} className={card}>
                <span className="font-semibold">{t.title}</span>
                <span className="mt-1 block text-sm text-muted">{formatDate(t.departureDate)} · {t.durationDays} days · {formatMoney(t.pricePerPersonMinor, t.currencyCode)} per person</span>
                <ApproxPrice minor={t.pricePerPersonMinor} currency={t.currencyCode} />
              </Link></li>
            ))}
          </ul>
        </section>
      )}
      {data.countries.map((c) => (
        <section key={c.name} aria-label={c.name} className="mt-10">
          <h2 className="mb-4 text-xl font-semibold">{c.name}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {c.destinations.map((d) => (
              <li key={d.id}><Link href={`/destinations/${d.slug}`} className={card}>
                <span className="font-semibold">{d.name}</span>
                {d.summary && <span className="mt-1 block text-sm text-muted">{d.summary}</span>}
              </Link></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
