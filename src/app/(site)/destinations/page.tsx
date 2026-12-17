import type { Metadata } from "next";
import { DestinationCard } from "@/components/site/cards";
import { ButtonLink, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { listPublicDestinations } from "@/server/public/destinations";

export const metadata: Metadata = {
  title: "Destinations",
  description: "Explore our destinations across Pakistan, from lush valleys to high mountain passes.",
  alternates: { canonical: "/destinations" },
};

export default async function DestinationsPage() {
  const list = await listPublicDestinations({ featuredFirst: true });
  return (
    <Section>
      <Container>
        <SectionHeading as="h1" eyebrow="Destinations" title="Explore Pakistan" description="Pick a destination to see what to do, where to stay and how to get there." />
        {list.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{list.map((d) => <DestinationCard key={d.id} d={d} />)}</div>
        ) : (
          <EmptyState title="Destinations are coming soon" description="We are preparing our destination guides." action={<ButtonLink href="/plan-your-trip" variant="secondary">Plan Your Trip</ButtonLink>} />
        )}
      </Container>
    </Section>
  );
}
