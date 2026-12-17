import type { Metadata } from "next";
import Link from "next/link";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { DestinationCard, PackageCard, TourCard } from "@/components/site/cards";
import { FaqList } from "@/components/site/faq-list";
import { Hero } from "@/components/site/hero";
import { JsonLd } from "@/components/site/json-ld";
import { ButtonLink, Card, CardBody, CardTitle, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { openGraph } from "@/lib/metadata";
import { organizationSchema, faqSchema } from "@/lib/seo";
import { getContentBlock, listPublicFaqs, listPublicTestimonials } from "@/server/public/content";
import { listPublicDestinations } from "@/server/public/destinations";
import { listPublicPackages } from "@/server/public/packages";
import { getSiteSettings } from "@/server/public/settings";
import { listHomepageTours } from "@/server/public/tours";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSiteSettings();
  const title = s.homepageHeadline || "Discover Pakistan, Your Way.";
  const description = s.homepageDescription || s.businessDescription || undefined;
  return {
    title: { absolute: `${s.companyName} | ${title}` },
    description,
    alternates: { canonical: "/" },
    openGraph: openGraph({ siteName: s.companyName, title: `${s.companyName} | ${title}`, description, path: "/", image: s.heroImageUrl }),
  };
}

export default async function HomePage() {
  const [settings, tours, destinations, packages, why, how, testimonials, faqs] = await Promise.all([
    getSiteSettings(), listHomepageTours(3), listPublicDestinations({ limit: 6, featuredFirst: true }),
    listPublicPackages({ limit: 3, featuredOnly: true }), getContentBlock("why_choose_us"), getContentBlock("how_it_works"),
    listPublicTestimonials(3), listPublicFaqs(8),
  ]);

  return (
    <>
      <JsonLd data={[
        organizationSchema({
          name: settings.companyName, description: settings.businessDescription, logoUrl: settings.logoUrl, phone: settings.primaryPhone,
          email: settings.businessEmail, address: settings.officeAddress, city: settings.city, country: settings.country,
          social: [settings.facebookUrl, settings.instagramUrl, settings.tiktokUrl, settings.youtubeUrl],
        }),
        faqSchema(faqs.map((f) => ({ question: f.question, answer: f.answer }))),
      ]} />

      <Hero
        headline={settings.homepageHeadline || "Discover Pakistan, Your Way."}
        description={settings.homepageDescription || "Explore breathtaking destinations, choose your perfect stay, and create unforgettable journeys."}
        imageUrl={settings.heroImageUrl}
      />

      <Section id="upcoming-tours">
        <Container>
          <SectionHeading eyebrow="Upcoming Tours & Departures" title="Your Next Adventure Starts Here." description="Join one of our organised group departures, with fixed dates and clear pricing." />
          {tours.length > 0 ? (
            <>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{tours.map((t) => <TourCard key={t.id} t={t} />)}</div>
              <div className="mt-10"><ButtonLink href="/tours" variant="secondary">See all upcoming tours</ButtonLink></div>
            </>
          ) : (
            <EmptyState title="No upcoming departures right now" description="New group tours are published here as soon as they are scheduled. You can also plan a private trip your own way." action={<ButtonLink href="/plan-your-trip" variant="secondary">Plan Your Trip</ButtonLink>} />
          )}
        </Container>
      </Section>

      {destinations.length > 0 && (
        <Section tone="warm" id="destinations">
          <Container>
            <SectionHeading eyebrow="Popular Destinations" title="Where will you go next?" description="From green valleys to high mountain passes, explore the places travellers love most." />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{destinations.map((d) => <DestinationCard key={d.id} d={d} />)}</div>
            <div className="mt-10"><ButtonLink href="/destinations" variant="secondary">View all destinations</ButtonLink></div>
          </Container>
        </Section>
      )}

      {packages.length > 0 && (
        <Section id="packages">
          <Container>
            <SectionHeading eyebrow="Featured Tour Packages" title="Ready-made journeys" description="Carefully planned itineraries you can book as they are, or use as a starting point." />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{packages.map((p) => <PackageCard key={p.id} p={p} />)}</div>
            <div className="mt-10"><ButtonLink href="/packages" variant="secondary">Browse all packages</ButtonLink></div>
          </Container>
        </Section>
      )}

      <Section tone="alt" id="plan">
        <Container size="narrow" className="text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.14em] text-brand">Plan a Custom Trip</p>
          <h2 className="text-h1 font-semibold">Your dates. Your stay. Your route.</h2>
          <p className="mx-auto mt-5 max-w-xl text-lead text-muted">Choose destinations, hotels, vehicles and services, and get an estimate. No account needed.</p>
          <div className="mt-8 flex justify-center"><ButtonLink href="/plan-your-trip" size="lg">Plan Your Trip</ButtonLink></div>
        </Container>
      </Section>

      {why && (why.items.length > 0 || why.body) && (
        <Section id="why-us">
          <Container>
            <SectionHeading eyebrow="Why Choose Us" title={why.title ?? "Why travel with us"} />
            {why.items.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {why.items.map((i) => <Card key={i.title}><CardBody><CardTitle>{i.title}</CardTitle><p className="mt-2 text-sm text-muted">{i.text}</p></CardBody></Card>)}
              </div>
            ) : <p className="max-w-3xl text-lead text-muted">{why.body}</p>}
          </Container>
        </Section>
      )}

      {how && how.steps.length > 0 && (
        <Section tone="warm" id="how-it-works">
          <Container>
            <SectionHeading eyebrow="How It Works" title={how.title ?? "How it works"} />
            <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {how.steps.map((s, i) => (
                <li key={s.title}>
                  <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-brand text-sm font-semibold text-on-brand">{i + 1}</span>
                  <h3 className="mt-4 text-lg font-semibold tracking-tight">{s.title}</h3>
                  <p className="mt-1.5 text-sm text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </Container>
        </Section>
      )}

      {testimonials.length > 0 && (
        <Section id="testimonials">
          <Container>
            <SectionHeading eyebrow="Customer Testimonials" title="What our travellers say" />
            <div className="grid gap-6 md:grid-cols-3">
              {testimonials.map((t) => (
                <Card key={t.id}>
                  <CardBody>
                    <p className="text-sm text-brand" aria-label={`${t.rating} out of 5 stars`}>{"★".repeat(t.rating)}<span className="text-border-strong">{"★".repeat(5 - t.rating)}</span></p>
                    <blockquote className="mt-3 text-[0.9375rem] text-foreground">“{t.body}”</blockquote>
                    <p className="mt-4 text-sm font-medium">{t.customerName}</p>
                    {(t.location || t.tourName) && <p className="text-sm text-muted">{[t.location, t.tourName].filter(Boolean).join(" · ")}</p>}
                  </CardBody>
                </Card>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {faqs.length > 0 && (
        <Section tone="alt" id="faq">
          <Container size="narrow">
            <SectionHeading eyebrow="FAQ" title="Frequently asked questions" />
            <FaqList faqs={faqs} />
          </Container>
        </Section>
      )}

      <Section id="contact-cta">
        <Container size="narrow" className="text-center">
          <h2 className="text-h1 font-semibold">Ready to start planning?</h2>
          <p className="mx-auto mt-5 max-w-xl text-lead text-muted">Talk to our team, or start building your trip right now.</p>
          <div className="mt-8 flex flex-col items-center gap-4">
            {hasContactMethod(settings) ? <ContactActions settings={settings} /> : <ButtonLink href="/plan-your-trip" size="lg">Plan Your Trip</ButtonLink>}
            <Link href="/contact" className="text-sm text-brand hover:underline">Contact details</Link>
          </div>
        </Container>
      </Section>
    </>
  );
}
