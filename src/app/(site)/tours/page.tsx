import type { Metadata } from "next";
import Link from "next/link";
import { TourCard } from "@/components/site/cards";
import { TourFilters } from "@/components/site/tour-filters";
import { ButtonLink, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { plural } from "@/lib/format";
import { parseTourSearch } from "@/lib/tour-filters";
import { getSiteSettings } from "@/server/public/settings";
import { getTourFilterOptions, listUpcomingTours } from "@/server/public/tours";

export const metadata: Metadata = {
  title: "Upcoming Tours & Departures",
  description: "Organised group tours with fixed departure dates, clear pricing and live seat availability.",
  alternates: { canonical: "/tours" }, // filtered views all point to the unfiltered page
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ToursPage({ searchParams }: Props) {
  const { filters, values, active } = parseTourSearch(await searchParams);
  const [options, tours, settings] = await Promise.all([getTourFilterOptions(), listUpcomingTours({ ...filters, limit: 60 }), getSiteSettings()]);

  return (
    <Section>
      <Container>
        <SectionHeading as="h1" eyebrow="Upcoming Tours & Departures" title="Your Next Adventure Starts Here." description="Group departures with fixed dates, a clear price per person and live seat availability." />
        {options.total > 0 && <TourFilters options={options} values={values} currency={settings.defaultCurrency} />}
        <div className="mt-8" aria-live="polite">
          {options.total > 0 && <p className="mb-6 text-sm text-muted">{active ? `${plural(tours.length, "tour")} match your filters` : `${plural(tours.length, "upcoming tour")}`}</p>}
          {tours.length > 0 ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{tours.map((t) => <TourCard key={t.id} t={t} />)}</div>
          ) : active ? (
            <EmptyState title="No tours match these filters" description="Try widening your dates or budget, or clear the filters." action={<Link href="/tours" className="text-sm font-medium text-brand hover:underline">Clear all filters</Link>} />
          ) : (
            <EmptyState title="No upcoming departures right now" description="New group tours are published here as soon as they are scheduled. You can also plan a private trip your own way." action={<ButtonLink href="/plan-your-trip" variant="secondary">Plan Your Trip</ButtonLink>} />
          )}
        </div>
      </Container>
    </Section>
  );
}
