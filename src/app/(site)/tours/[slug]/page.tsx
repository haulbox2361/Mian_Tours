import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { JsonLd } from "@/components/site/json-ld";
import { ReserveForm } from "@/components/site/reserve-form";
import { SeatMeter } from "@/components/site/seat-meter";
import { SmartImage } from "@/components/site/smart-image";
import { ButtonLink, Card, CardBody, Container, Section, StatusBadge } from "@/components/ui";
import { ApproxPrice } from "@/components/site/approx-price";
import { formatDate, formatDateRange, formatMoney, paragraphs, plural } from "@/lib/format";
import { buildTourQuestionMessage } from "@/lib/whatsapp-messages";
import { breadcrumbSchema, tourSchema } from "@/lib/seo";
import { openGraph } from "@/lib/metadata";
import { getSiteSettings } from "@/server/public/settings";
import { getPublicTour } from "@/server/public/tours";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [res, site] = await Promise.all([getPublicTour(slug), getSiteSettings()]);
  if (!res) return { title: "Tour not found", robots: { index: false } };
  const t = res.tour;
  const title = t.seoTitle || `${t.title} — ${formatDateRange(t.departureDate, t.returnDate)}`;
  const description = t.seoDescription || t.summary || undefined;
  return {
    title, description, alternates: { canonical: `/tours/${t.slug}` },
    openGraph: openGraph({ siteName: site.companyName, title, description, path: `/tours/${t.slug}`, image: t.coverImageUrl }),
  };
}

function List({ title, items, tone }: { title: string; items: string[]; tone: "yes" | "no" }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-h3 font-semibold">{title}</h3>
      <ul className="mt-4 space-y-2.5">
        {items.map((i) => (
          <li key={i} className="flex gap-3 text-[0.9375rem]">
            <span aria-hidden="true" className={tone === "yes" ? "text-success" : "text-danger"}>{tone === "yes" ? "✓" : "✕"}</span>
            <span><span className="sr-only">{tone === "yes" ? "Included: " : "Not included: "}</span>{i}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function TourPage({ params }: Props) {
  const { slug } = await params;
  const res = await getPublicTour(slug);
  if (!res) notFound();
  const { tour: t, itinerary, images } = res;
  const settings = await getSiteSettings();
  const path = `/tours/${t.slug}`;
  const message = buildTourQuestionMessage({ tourTitle: t.title, departureDate: t.departureDate, departureCity: t.departureCity });

  return (
    <>
      <JsonLd data={[
        tourSchema({ name: t.title, description: t.summary ?? t.description, path, imageUrl: t.coverImageUrl, departureDate: t.departureDate, returnDate: t.returnDate, priceMinor: t.pricePerPersonMinor, currency: t.currencyCode, bookable: t.reservable }),
        breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Upcoming Tours", path: "/tours" }, { name: t.title, path }]),
      ]} />
      <Section className="pb-10 pt-10 sm:pt-14">
        <Container>
          <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Upcoming Tours", href: "/tours" }, { name: t.title }]} />
          <div className="grid gap-10 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <StatusBadge kind="tour" status={t.status} />
              <h1 className="mt-4 text-h1 font-semibold">{t.title}</h1>
              <p className="mt-3 text-lead text-muted">{t.destinationName} · {plural(t.durationDays, "day")}</p>
              <SmartImage src={t.coverImageUrl} alt={t.title} priority className="mt-8 aspect-[16/9] w-full rounded-lg" />
              {t.summary && <p className="mt-8 text-lead text-muted">{t.summary}</p>}
              {paragraphs(t.description).map((p, i) => <p key={i} className="mt-4 text-muted">{p}</p>)}
            </div>
            <aside>
              <Card className="lg:sticky lg:top-24"><CardBody>
                <p className="text-sm text-muted">Price per person</p>
                <p className="text-3xl font-semibold tracking-tight">{formatMoney(t.pricePerPersonMinor, t.currencyCode)}</p>
                <ApproxPrice minor={t.pricePerPersonMinor} currency={t.currencyCode} />
                <dl className="mt-6 space-y-3 text-sm">
                  <div className="flex justify-between gap-4"><dt className="text-muted">Departure</dt><dd className="text-right font-medium">{formatDate(t.departureDate)}</dd></div>
                  <div className="flex justify-between gap-4"><dt className="text-muted">Return</dt><dd className="text-right font-medium">{formatDate(t.returnDate)}</dd></div>
                  <div className="flex justify-between gap-4"><dt className="text-muted">Departing from</dt><dd className="text-right font-medium">{t.departureCity}</dd></div>
                  {t.meetingPoint && <div className="flex justify-between gap-4"><dt className="text-muted">Meeting point</dt><dd className="text-right">{t.meetingPoint}</dd></div>}
                  {t.transportationSummary && <div className="flex justify-between gap-4"><dt className="text-muted">Transport</dt><dd className="text-right">{t.transportationSummary}</dd></div>}
                  {t.accommodationSummary && <div className="flex justify-between gap-4"><dt className="text-muted">Accommodation</dt><dd className="text-right">{t.accommodationSummary}</dd></div>}
                </dl>
                <SeatMeter remaining={t.seatsRemaining} total={t.totalSeats} className="mt-6" />
                <div className="mt-6 space-y-3">
                  {t.reservable
                    ? <ButtonLink href="#reserve" size="lg" className="w-full">Reserve Your Seat</ButtonLink>
                    : <p className="rounded-md bg-surface-alt px-4 py-3 text-sm text-muted">{t.seatsRemaining === 0 ? "This tour is fully booked. Contact us about other dates or a private trip." : "Reservations are not open for this tour."}</p>}
                  {hasContactMethod(settings) && <ContactActions settings={settings} size="md" whatsappMessage={message} />}
                  {!hasContactMethod(settings) && !t.reservable && <ButtonLink href="/contact" variant="secondary" className="w-full">Contact us</ButtonLink>}
                </div>
              </CardBody></Card>
            </aside>
          </div>
        </Container>
      </Section>

      {(itinerary.length > 0 || t.included.length > 0 || t.excluded.length > 0) && (
        <Section tone="warm" className="py-12 sm:py-16">
          <Container className="grid gap-12 lg:grid-cols-3">
            {itinerary.length > 0 && (
              <div className="lg:col-span-2">
                <h2 className="text-h2 font-semibold">Itinerary</h2>
                <ol className="mt-8 space-y-6 border-l border-border-strong pl-6">
                  {itinerary.map((d) => (
                    <li key={d.id} className="relative">
                      <span aria-hidden="true" className="absolute -left-[1.95rem] top-1 size-3 rounded-full bg-brand ring-4 ring-surface-warm" />
                      <p className="text-xs font-semibold uppercase tracking-wide text-brand">Day {d.dayNumber}</p>
                      <h3 className="mt-1 text-lg font-semibold tracking-tight">{d.title}</h3>
                      {d.description && <p className="mt-1.5 text-sm text-muted">{d.description}</p>}
                    </li>
                  ))}
                </ol>
                <p className="mt-6 text-xs text-muted">Itineraries are plans and may change with weather and road conditions.</p>
              </div>
            )}
            <div className="space-y-10">
              <List title="Included" items={t.included} tone="yes" />
              <List title="Not included" items={t.excluded} tone="no" />
            </div>
          </Container>
        </Section>
      )}

      {t.reservable && (
        <Section id="reserve" className="scroll-mt-20 py-12 sm:py-16">
          <Container size="narrow">
            <h2 className="text-h2 font-semibold">Reserve Your Seat</h2>
            <p className="mt-3 text-muted">Tell us who is travelling. We will contact you to confirm your seats; nothing is charged online.</p>
            <div className="mt-8">
              <ReserveForm tourSlug={t.slug} idempotencyKey={crypto.randomUUID()} seatsRemaining={t.seatsRemaining}
                pricePerPersonMinor={t.pricePerPersonMinor} currencyCode={t.currencyCode} whatsappNumber={settings.whatsappNumber} />
            </div>
          </Container>
        </Section>
      )}

      {images.length > 0 && (
        <Section className="py-12 sm:py-16"><Container>
          <h2 className="mb-6 text-h3 font-semibold">Photos</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{images.map((im) => <li key={im.id} className="overflow-hidden rounded-lg"><SmartImage src={im.url} alt={im.altText ?? t.title} className="aspect-[4/3] w-full" /></li>)}</ul>
        </Container></Section>
      )}

      {(t.bookingTerms || t.cancellationPolicy) && (
        <Section className="py-12 sm:py-16">
          <Container size="narrow" className="space-y-10">
            {t.bookingTerms && <div><h2 className="text-h3 font-semibold">Booking terms</h2><div className="mt-4 space-y-3 text-muted">{paragraphs(t.bookingTerms).map((p, i) => <p key={i}>{p}</p>)}</div></div>}
            {t.cancellationPolicy && <div><h2 className="text-h3 font-semibold">Cancellation policy</h2><div className="mt-4 space-y-3 text-muted">{paragraphs(t.cancellationPolicy).map((p, i) => <p key={i}>{p}</p>)}</div></div>}
          </Container>
        </Section>
      )}
    </>
  );
}
