import type { Metadata } from "next";
import { ContactActions, hasContactMethod } from "@/components/site/contact-actions";
import { ButtonLink, Card, CardBody, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { getSiteSettings } from "@/server/public/settings";

export const metadata: Metadata = {
  title: "Contact Us",
  description: "Get in touch with our team to plan your trip.",
  alternates: { canonical: "/contact" },
};

export default async function ContactPage() {
  const s = await getSiteSettings();
  const address = [s.officeAddress, s.city, s.country].filter(Boolean).join(", ");
  // Empty fields are hidden, never replaced with made-up details.
  const rows: { label: string; node: React.ReactNode }[] = [
    s.primaryPhone ? { label: "Phone", node: <a className="hover:underline" href={`tel:${s.primaryPhone.replace(/[^\d+]/g, "")}`}>{s.primaryPhone}</a> } : null,
    s.secondaryPhone ? { label: "Alternate phone", node: <a className="hover:underline" href={`tel:${s.secondaryPhone.replace(/[^\d+]/g, "")}`}>{s.secondaryPhone}</a> } : null,
    s.businessEmail ? { label: "Email", node: <a className="hover:underline" href={`mailto:${s.businessEmail}`}>{s.businessEmail}</a> } : null,
    address ? { label: "Office", node: address } : null,
    s.workingHours ? { label: "Working hours", node: s.workingHours } : null,
  ].filter(Boolean) as { label: string; node: React.ReactNode }[];

  return (
    <Section>
      <Container size="narrow">
        <SectionHeading as="h1" eyebrow="Contact Us" title="We’d love to hear from you" description="Questions about a tour or planning your own trip? Reach out." />
        {rows.length > 0 || hasContactMethod(s) ? (
          <div className="space-y-8">
            {hasContactMethod(s) && <ContactActions settings={s} whatsappMessage="Hello, I have a question about a trip." />}
            {rows.length > 0 && (
              <Card><CardBody>
                <dl className="divide-y divide-border">
                  {rows.map((r) => <div key={r.label} className="flex flex-col gap-1 py-4 first:pt-0 last:pb-0 sm:flex-row sm:justify-between"><dt className="text-sm text-muted">{r.label}</dt><dd className="font-medium sm:text-right">{r.node}</dd></div>)}
                </dl>
                {s.googleMapsUrl && <div className="mt-6"><ButtonLink href={s.googleMapsUrl} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm">View on Google Maps</ButtonLink></div>}
              </CardBody></Card>
            )}
          </div>
        ) : (
          <EmptyState title="Contact details are coming soon" description="Our contact information will appear here shortly." />
        )}
      </Container>
    </Section>
  );
}
