import type { Metadata } from "next";
import { ButtonLink, Container, EmptyState, Section, SectionHeading } from "@/components/ui";
import { paragraphs } from "@/lib/format";
import { getContentBlock } from "@/server/public/content";
import { getSiteSettings } from "@/server/public/settings";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSiteSettings();
  return { title: "About Us", description: s.businessDescription ?? `Learn more about ${s.companyName}.`, alternates: { canonical: "/about" } };
}

export default async function AboutPage() {
  const [settings, why] = await Promise.all([getSiteSettings(), getContentBlock("why_choose_us")]);
  const body = paragraphs(settings.aboutUs || settings.businessDescription);
  return (
    <Section>
      <Container size="narrow">
        <SectionHeading as="h1" eyebrow="About Us" title={`About ${settings.companyName}`} />
        {body.length > 0 ? (
          <div className="space-y-5 text-lead text-muted">{body.map((p, i) => <p key={i}>{p}</p>)}</div>
        ) : (
          <EmptyState title="Our story is coming soon" description="We are still writing this page." action={<ButtonLink href="/contact" variant="secondary">Contact us</ButtonLink>} />
        )}
        {why && why.items.length > 0 && (
          <div className="mt-16">
            <h2 className="text-h2 font-semibold">{why.title ?? "Why choose us"}</h2>
            <dl className="mt-8 grid gap-6 sm:grid-cols-2">
              {why.items.map((i) => <div key={i.title}><dt className="font-semibold">{i.title}</dt><dd className="mt-1 text-sm text-muted">{i.text}</dd></div>)}
            </dl>
          </div>
        )}
      </Container>
    </Section>
  );
}
