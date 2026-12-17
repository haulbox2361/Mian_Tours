import type { Metadata } from "next";
import Link from "next/link";
import { TripPlanner } from "@/components/planner/trip-planner";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { ButtonLink, Container, EmptyState, Section } from "@/components/ui";
import { todayInPakistan } from "@/lib/tour-status";
import { loadPlannerCatalog } from "@/server/planner/catalog";
import { getSiteSettings } from "@/server/public/settings";

export const metadata: Metadata = {
  title: "Plan Your Trip",
  description: "Build your own private tour: choose destinations, hotels, transport and services, and get an instant estimate.",
  alternates: { canonical: "/plan-your-trip" },
};

export default async function PlanYourTripPage() {
  const [catalog, settings] = await Promise.all([loadPlannerCatalog(), getSiteSettings()]);
  const canPlan = catalog.destinations.length > 0 && catalog.cities.length > 0;

  return (
    <Section>
      <Container>
        <header className="mb-10 max-w-2xl">
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.14em] text-brand">Plan Your Trip</p>
          <h1 className="text-h1 font-semibold">Build your own journey</h1>
          <p className="mt-4 text-lead text-muted">Choose where to go, where to stay and how to travel. You will see a suggested itinerary and an estimate before you send anything.</p>
        </header>

        {canPlan ? (
          <TripPlanner catalog={catalog} whatsappNumber={settings.whatsappNumber} today={todayInPakistan()} />
        ) : (
          <EmptyState
            title="The trip planner is not available right now"
            description="Please contact us and our team will plan your trip with you."
            action={hasContactMethod(settings) ? <ContactActions settings={settings} whatsappMessage="Hello, I would like to plan a trip." /> : <ButtonLink href="/contact">Contact us</ButtonLink>}
          />
        )}

        {canPlan && (
          <p className="mt-12 text-sm text-muted">
            Prefer a ready-made trip? Browse <Link href="/tours" className="text-brand hover:underline">upcoming group tours</Link> or <Link href="/packages" className="text-brand hover:underline">tour packages</Link>.
            {hasContactMethod(settings) ? " Or talk to us directly:" : ""}
          </p>
        )}
        {canPlan && hasContactMethod(settings) && <div className="mt-4"><ContactActions settings={settings} whatsappMessage="Hello, I would like to plan a trip." /></div>}
      </Container>
    </Section>
  );
}
