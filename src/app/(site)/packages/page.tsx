import type { Metadata } from "next";
import { PackageCard } from "@/components/site/cards";
import { ButtonLink, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { listPublicPackages } from "@/server/public/packages";

export const metadata: Metadata = {
  title: "Tour Packages",
  description: "Ready-made tour packages with planned itineraries across Pakistan.",
  alternates: { canonical: "/packages" },
};

export default async function PackagesPage() {
  const list = await listPublicPackages();
  return (
    <Section>
      <Container>
        <SectionHeading as="h1" eyebrow="Tour Packages" title="Ready-made journeys" description="Planned itineraries you can take as they are, or tailor to your own dates." />
        {list.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{list.map((p) => <PackageCard key={p.id} p={p} />)}</div>
        ) : (
          <EmptyState title="Packages are coming soon" description="You can still plan a private trip your own way." action={<ButtonLink href="/plan-your-trip" variant="secondary">Plan Your Trip</ButtonLink>} />
        )}
      </Container>
    </Section>
  );
}
