import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container, Section } from "@/components/ui";
import { paragraphs } from "@/lib/format";
import { LEGAL_PAGES, getContentBlock } from "@/server/public/content";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const label = LEGAL_PAGES[slug];
  if (!label) return { title: "Not found", robots: { index: false } };
  return { title: label, alternates: { canonical: `/legal/${slug}` } };
}

export default async function LegalPage({ params }: Props) {
  const { slug } = await params;
  if (!LEGAL_PAGES[slug]) notFound();
  const block = await getContentBlock(slug);
  if (!block?.body) notFound();
  return (
    <Section>
      <Container size="narrow">
        <h1 className="text-h1 font-semibold">{block.title || LEGAL_PAGES[slug]}</h1>
        <div className="mt-8 space-y-5 text-muted">{paragraphs(block.body).map((p, i) => <p key={i}>{p}</p>)}</div>
      </Container>
    </Section>
  );
}
