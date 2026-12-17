import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { TourCard } from "@/components/site/cards";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { JsonLd } from "@/components/site/json-ld";
import { SmartImage } from "@/components/site/smart-image";
import { ButtonLink, Card, CardBody, Container, Section, SectionHeading } from "@/components/ui";
import { formatMoney, paragraphs, plural } from "@/lib/format";
import { breadcrumbSchema } from "@/lib/seo";
import { buildPackageQuotationMessage } from "@/lib/whatsapp-messages";
import { getPublicPackage } from "@/server/public/packages";
import { openGraph } from "@/lib/metadata";
import { getSiteSettings } from "@/server/public/settings";
import { listUpcomingTours } from "@/server/public/tours";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [res, site] = await Promise.all([getPublicPackage(slug), getSiteSettings()]);
  if (!res) return { title: "Package not found", robots: { index: false } };
  const p = res.pkg;
  const title = p.seoTitle || p.title;
  const description = p.seoDescription || p.summary || undefined;
  return { title, description, alternates: { canonical: `/packages/${p.slug}` }, openGraph: openGraph({ siteName: site.companyName, title, description, path: `/packages/${p.slug}`, image: p.coverImageUrl }) };
}

export default async function PackagePage({ params }: Props) {
  const { slug } = await params;
  const res = await getPublicPackage(slug);
  if (!res) notFound();
  const { pkg: p, days, destinations } = res;
  const [settings, departures] = await Promise.all([getSiteSettings(), listUpcomingTours({ packageId: p.id, limit: 3 })]);
  const path = `/packages/${p.slug}`;

  return (
    <>
      <JsonLd data={breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Tour Packages", path: "/packages" }, { name: p.title, path }])} />
      <Section className="pb-10 pt-10 sm:pt-14">
        <Container>
          <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Tour Packages", href: "/packages" }, { name: p.title }]} />
          <div className="grid gap-10 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand">{plural(p.durationDays, "day")} / {plural(p.durationNights, "night")}</p>
              <h1 className="mt-3 text-h1 font-semibold">{p.title}</h1>
              {destinations.length > 0 && (
                <p className="mt-3 text-lead text-muted">
                  {destinations.map((d, i) => <span key={d.id}>{i > 0 && " → "}<Link href={`/destinations/${d.slug}`} className="hover:text-foreground hover:underline">{d.name}</Link></span>)}
                </p>
              )}
              <SmartImage src={p.coverImageUrl} alt={p.title} priority className="mt-8 aspect-[16/9] w-full rounded-lg" />
              {p.summary && <p className="mt-8 text-lead text-muted">{p.summary}</p>}
              {paragraphs(p.description).map((t, i) => <p key={i} className="mt-4 text-muted">{t}</p>)}
            </div>
            <aside>
              <Card className="lg:sticky lg:top-24"><CardBody>
                <p className="text-sm text-muted">{p.startingPriceMinor != null ? "Starting from, per person" : "Pricing"}</p>
                <p className="text-3xl font-semibold tracking-tight">{p.startingPriceMinor != null ? formatMoney(p.startingPriceMinor, p.currencyCode) : "On request"}</p>
                <p className="mt-3 text-sm text-muted">Final pricing depends on your dates, hotels and group size.</p>
                <div className="mt-6 space-y-3">
                  <ButtonLink href="/plan-your-trip" className="w-full">Plan this trip</ButtonLink>
                  {hasContactMethod(settings) && <ContactActions settings={settings} size="md" whatsappLabel="Request a quotation on WhatsApp"
                    whatsappMessage={buildPackageQuotationMessage({ packageTitle: p.title, durationDays: p.durationDays, destinations: destinations.map((d) => d.name), startingPrice: p.startingPriceMinor != null ? { amountMinor: p.startingPriceMinor, currency: p.currencyCode } : null })} />}
                </div>
              </CardBody></Card>
            </aside>
          </div>
        </Container>
      </Section>

      {(days.length > 0 || p.included.length > 0 || p.excluded.length > 0) && (
        <Section tone="warm" className="py-12 sm:py-16">
          <Container className="grid gap-12 lg:grid-cols-3">
            {days.length > 0 && (
              <div className="lg:col-span-2">
                <h2 className="text-h2 font-semibold">Suggested itinerary</h2>
                <ol className="mt-8 space-y-6 border-l border-border-strong pl-6">
                  {days.map((d) => (
                    <li key={d.id} className="relative">
                      <span aria-hidden="true" className="absolute -left-[1.95rem] top-1 size-3 rounded-full bg-brand ring-4 ring-surface-warm" />
                      <p className="text-xs font-semibold uppercase tracking-wide text-brand">Day {d.dayNumber}</p>
                      <h3 className="mt-1 text-lg font-semibold tracking-tight">{d.title}</h3>
                      {d.description && <p className="mt-1.5 text-sm text-muted">{d.description}</p>}
                    </li>
                  ))}
                </ol>
                <p className="mt-6 text-xs text-muted">This is a suggested plan, not a confirmed arrangement. Details are confirmed in your quotation.</p>
              </div>
            )}
            <div className="space-y-10">
              {[["Included", p.included, "text-success", "✓"], ["Not included", p.excluded, "text-danger", "✕"]].map(([title, items, cls, mark]) => (
                (items as string[]).length > 0 && (
                  <div key={title as string}>
                    <h3 className="text-h3 font-semibold">{title as string}</h3>
                    <ul className="mt-4 space-y-2.5">{(items as string[]).map((i) => <li key={i} className="flex gap-3 text-[0.9375rem]"><span aria-hidden="true" className={cls as string}>{mark as string}</span><span>{i}</span></li>)}</ul>
                  </div>
                )
              ))}
            </div>
          </Container>
        </Section>
      )}

      {departures.length > 0 && (
        <Section className="py-12 sm:py-16"><Container>
          <SectionHeading title="Upcoming departures for this package" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{departures.map((t) => <TourCard key={t.id} t={t} />)}</div>
        </Container></Section>
      )}
    </>
  );
}
