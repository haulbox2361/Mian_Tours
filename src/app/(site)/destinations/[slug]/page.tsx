import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { DestinationCard, PackageCard, TourCard } from "@/components/site/cards";
import { JsonLd } from "@/components/site/json-ld";
import { SmartImage } from "@/components/site/smart-image";
import { Badge, ButtonLink, Card, CardBody, CardTitle, Container, Section, SectionHeading } from "@/components/ui";
import { formatMoney, paragraphs, plural, rateLabel } from "@/lib/format";
import { breadcrumbSchema, destinationSchema } from "@/lib/seo";
import { openGraph } from "@/lib/metadata";
import { getPublicDestination } from "@/server/public/destinations";
import { listPublicPackages } from "@/server/public/packages";
import { getSiteSettings } from "@/server/public/settings";
import { listUpcomingTours } from "@/server/public/tours";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [page, site] = await Promise.all([getPublicDestination(slug), getSiteSettings()]);
  if (!page) return { title: "Destination not found", robots: { index: false } };
  const d = page.destination;
  const title = d.seoTitle || d.name;
  const description = d.seoDescription || d.summary || undefined;
  return {
    title, description, alternates: { canonical: `/destinations/${d.slug}` },
    openGraph: openGraph({ siteName: site.companyName, title, description, path: `/destinations/${d.slug}`, image: d.coverImageUrl, type: "article" }),
  };
}

export default async function DestinationPage({ params }: Props) {
  const { slug } = await params;
  const page = await getPublicDestination(slug);
  if (!page) notFound();
  const { destination: d, images, activities, hotels, vehicles, related } = page;
  const [settings, tours, allPackages] = await Promise.all([
    getSiteSettings(), listUpcomingTours({ destinationId: d.id, limit: 3 }), listPublicPackages({ limit: 100 }),
  ]);
  const packages = allPackages.filter((p) => page.packages.some((x) => x.id === p.id));
  const path = `/destinations/${d.slug}`;

  return (
    <>
      <JsonLd data={[
        destinationSchema({ name: d.name, description: d.summary ?? d.description, path, imageUrl: d.coverImageUrl, attractions: d.attractions }),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Destinations", path: "/destinations" }, { name: d.name, path }]),
      ]} />

      <div className="relative isolate overflow-hidden bg-surface-alt">
        <SmartImage src={d.coverImageUrl} alt={`${d.name} cover`} priority className="absolute inset-0 -z-10 size-full" />
        {d.coverImageUrl && <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/60 via-black/20 to-black/10" />}
        <Container className="flex min-h-[22rem] flex-col justify-end pb-10 pt-24 sm:min-h-[28rem]">
          <h1 className={`text-display font-semibold ${d.coverImageUrl ? "text-white" : "text-foreground"}`}>{d.name}</h1>
          {d.summary && <p className={`mt-4 max-w-2xl text-lead ${d.coverImageUrl ? "text-white/90" : "text-muted"}`}>{d.summary}</p>}
        </Container>
      </div>

      <Container className="pt-8">
        <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Destinations", href: "/destinations" }, { name: d.name }]} />
      </Container>

      <Section className="pt-4 sm:pt-8">
        <Container className="grid gap-12 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <h2 className="text-h2 font-semibold">About {d.name}</h2>
            {paragraphs(d.description).map((p, i) => <p key={i} className="text-lead text-muted">{p}</p>)}
            {d.attractions.length > 0 && (
              <div>
                <h3 className="text-h3 font-semibold">Top attractions</h3>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {d.attractions.map((a) => <li key={a} className="flex items-center gap-3 rounded-md bg-surface-alt px-4 py-3 text-[0.9375rem]"><span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />{a}</li>)}
                </ul>
              </div>
            )}
          </div>
          <aside className="space-y-4">
            <Card><CardBody>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Good to know</h3>
              <dl className="mt-4 space-y-4 text-sm">
                {d.bestSeason && <div><dt className="font-medium">Best time to visit</dt><dd className="mt-1 text-muted">{d.bestSeason}</dd></div>}
                {d.travelInfo && <div><dt className="font-medium">Travel information</dt><dd className="mt-1 text-muted">{d.travelInfo}</dd></div>}
              </dl>
              <ButtonLink href="/plan-your-trip" className="mt-6 w-full">Plan a trip here</ButtonLink>
            </CardBody></Card>
          </aside>
        </Container>
      </Section>

      {images.length > 0 && (
        <Section tone="warm" className="py-12 sm:py-16">
          <Container>
            <h2 className="mb-6 text-h3 font-semibold">Gallery</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {images.map((im) => <li key={im.id} className="overflow-hidden rounded-lg"><SmartImage src={im.url} alt={im.altText ?? `${d.name} photo`} className="aspect-[4/3] w-full" /></li>)}
            </ul>
          </Container>
        </Section>
      )}

      {activities.length > 0 && (
        <Section className="py-12 sm:py-16">
          <Container>
            <h2 className="mb-6 text-h3 font-semibold">Things to do</h2>
            <ul className="flex flex-wrap gap-2.5">
              {activities.map((a) => <li key={a.id}><Badge tone={a.isAdventure ? "brand" : "neutral"} className="px-3.5 py-2 text-sm">{a.name}</Badge></li>)}
            </ul>
          </Container>
        </Section>
      )}

      {hotels.length > 0 && (
        <Section tone="warm" className="py-12 sm:py-16">
          <Container>
            <SectionHeading title={`Where to stay in ${d.name}`} description="Stays available when you plan a trip with us." />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {hotels.map((h) => (
                <Card key={h.id}>
                  <SmartImage src={h.coverImageUrl} alt={h.name} className="aspect-[16/10] w-full" />
                  <CardBody>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <Badge tone="brand">{h.category.replace("_", " ")}</Badge>
                      {h.starRating && <span className="text-sm text-muted" aria-label={`${h.starRating} star`}>{"★".repeat(h.starRating)}</span>}
                    </div>
                    <CardTitle>{h.name}</CardTitle>
                    {h.description && <p className="mt-1.5 line-clamp-2 text-sm text-muted">{h.description}</p>}
                    {h.amenities.length > 0 && <p className="mt-3 text-xs text-muted">{h.amenities.slice(0, 4).join(" · ")}</p>}
                    <p className="mt-4 text-sm">{h.fromPriceMinor != null ? <><span className="text-muted">From </span><span className="font-semibold">{formatMoney(h.fromPriceMinor, h.currency)}</span><span className="text-muted"> / night</span></> : <span className="text-muted">Rates on request</span>}</p>
                  </CardBody>
                </Card>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {vehicles.length > 0 && (
        <Section className="py-12 sm:py-16">
          <Container>
            <SectionHeading title="Getting around" description="Vehicles available for private trips." />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {vehicles.map((v) => (
                <Card key={v.id}><CardBody>
                  <CardTitle>{v.name}</CardTitle>
                  <p className="mt-1 text-sm text-muted">{plural(v.passengerCapacity, "passenger")}{v.luggageCapacity ? ` · ${plural(v.luggageCapacity, "bag")}` : ""}</p>
                  <p className="mt-3 text-sm font-medium">{v.rate ? rateLabel(v.rate.model, v.rate.priceMinor, v.rate.currency) : "Price on request"}</p>
                </CardBody></Card>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {tours.length > 0 && (
        <Section tone="alt" className="py-12 sm:py-16">
          <Container>
            <SectionHeading title={`Upcoming tours to ${d.name}`} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{tours.map((t) => <TourCard key={t.id} t={t} />)}</div>
          </Container>
        </Section>
      )}

      {packages.length > 0 && (
        <Section className="py-12 sm:py-16">
          <Container>
            <SectionHeading title="Tour packages including this destination" />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{packages.map((p) => <PackageCard key={p.id} p={p} />)}</div>
          </Container>
        </Section>
      )}

      {related.length > 0 && (
        <Section tone="warm" className="py-12 sm:py-16">
          <Container>
            <SectionHeading title="Related destinations" />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{related.map((r) => <DestinationCard key={r.id} d={r} />)}</div>
          </Container>
        </Section>
      )}

      {hasContactMethod(settings) && (
        <Section className="py-12 sm:py-16">
          <Container size="narrow" className="text-center">
            <h2 className="text-h2 font-semibold">Questions about {d.name}?</h2>
            <div className="mt-6 flex justify-center"><ContactActions settings={settings} whatsappMessage={`Hello, I would like to know more about visiting ${d.name}.`} /></div>
          </Container>
        </Section>
      )}
    </>
  );
}
