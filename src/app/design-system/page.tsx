import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/site/logo";
import { SiteHeader } from "@/components/site/site-header";
import {
  Badge, Button, ButtonLink, Card, CardBody, CardTitle, Container, EmptyState, ErrorState, Field, Input, Section,
  SectionHeading, Select, Skeleton, Spinner, StatusBadge, TBody, TD, TH, THead, TR, Table, Textarea, TOUR_STATUS, INQUIRY_STATUS,
} from "@/components/ui";
import { getNavItems } from "@/lib/navigation";
import { InteractiveDemo } from "./interactive-demo";

export const metadata: Metadata = { title: "Design system", robots: { index: false, follow: false } };

const swatches = [
  ["background", "bg-background border"], ["surface-alt", "bg-surface-alt"], ["surface-warm", "bg-surface-warm border"],
  ["foreground", "bg-foreground"], ["muted", "bg-muted"], ["brand", "bg-brand"], ["brand-soft", "bg-brand-soft"],
  ["accent", "bg-accent"], ["accent-soft", "bg-accent-soft"], ["success", "bg-success"], ["warning", "bg-warning"], ["danger", "bg-danger"],
] as const;

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border py-10">
      <h3 className="mb-6 text-sm font-semibold uppercase tracking-[0.14em] text-muted">{title}</h3>
      {children}
    </div>
  );
}

export default function DesignSystemPage() {
  // Internal review page: hidden in production unless explicitly enabled.
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_DESIGN_GALLERY !== "true") notFound();
  const { items, cta } = getNavItems({ showInternational: false });

  return (
    <main>
      <SiteHeader items={items} cta={cta} />
      <Section className="pb-6 sm:pb-10">
        <Container>
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.14em] text-brand">Internal · not public</p>
          <h1 className="text-display font-semibold">Design system</h1>
          <p className="mt-5 max-w-2xl text-lead text-muted">
            Tokens and reusable components for Mian Tours &amp; Travels. Navigation links point to pages that are built in Part 04.
          </p>
        </Container>
      </Section>

      <Container className="pb-24">
        <Block title="Logo">
          <div className="flex flex-wrap items-center gap-10">
            <Logo />
            <div className="rounded-lg bg-surface-alt p-6"><Logo name="Mian Tours & Travels" /></div>
          </div>
        </Block>

        <Block title="Colour tokens">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {swatches.map(([name, cls]) => (
              <div key={name}>
                <div className={`h-16 rounded-md border-border ${cls}`} />
                <p className="mt-2 text-xs font-medium text-muted">{name}</p>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Typography">
          <div className="space-y-5">
            <p className="text-display font-semibold">Discover Pakistan, Your Way.</p>
            <p className="text-h1 font-semibold">Heading 1 — Popular destinations</p>
            <p className="text-h2 font-semibold">Heading 2 — Upcoming tours &amp; departures</p>
            <p className="text-h3 font-semibold">Heading 3 — Hunza Valley</p>
            <p className="text-lead text-muted">Lead paragraph. Explore breathtaking destinations and choose your perfect stay.</p>
            <p className="max-w-prose text-base">Body text. Clean, spacious and easy to read on every screen size, with deep charcoal on white for strong contrast.</p>
            <p className="text-sm text-muted">Small supporting text and captions.</p>
          </div>
        </Block>

        <Block title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Reserve Your Seat</Button>
            <Button variant="secondary">View Details</Button>
            <Button variant="ghost">Learn more</Button>
            <Button variant="danger">Cancel booking</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <ButtonLink href="/design-system" variant="secondary">Link button</ButtonLink>
          </div>
        </Block>

        <Block title="Form controls">
          <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
            <Field label="Full name" required><Input placeholder="Your name" /></Field>
            <Field label="WhatsApp number" hint="Include country code"><Input inputMode="tel" placeholder="+92…" /></Field>
            <Field label="Departure city"><Select defaultValue=""><option value="" disabled>Select a city</option><option>Lahore</option><option>Islamabad</option></Select></Field>
            <Field label="Email" error="Enter a valid email address"><Input defaultValue="not-an-email" /></Field>
            <Field label="Additional requirements" className="sm:col-span-2"><Textarea placeholder="Anything we should know?" /></Field>
            <Field label="Disabled field"><Input disabled defaultValue="Read only" /></Field>
          </div>
        </Block>

        <Block title="Cards">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <Card interactive>
              <div className="aspect-[4/3] bg-gradient-to-br from-brand-soft to-accent-soft" role="img" aria-label="Image placeholder" />
              <CardBody>
                <div className="mb-3 flex items-center justify-between"><StatusBadge kind="tour" status="booking_open" /><span className="text-sm text-muted">8 days</span></div>
                <CardTitle>Sample tour card</CardTitle>
                <p className="mt-1 text-sm text-muted">Layout example only. Real tours come from the database in Part 05.</p>
              </CardBody>
            </Card>
            <Card><CardBody><CardTitle>Plain card</CardTitle><p className="mt-1 text-sm text-muted">Border, soft radius, subtle shadow.</p></CardBody></Card>
          </div>
        </Block>

        <Block title="Badges and statuses">
          <div className="flex flex-wrap gap-2">
            <Badge>Neutral</Badge><Badge tone="brand">Brand</Badge><Badge tone="success">Success</Badge>
            <Badge tone="warning">Warning</Badge><Badge tone="danger">Danger</Badge><Badge tone="info">Info</Badge>
          </div>
          <p className="mb-2 mt-6 text-sm text-muted">Tour statuses</p>
          <div className="flex flex-wrap gap-2">{Object.keys(TOUR_STATUS).map((s) => <StatusBadge key={s} kind="tour" status={s} />)}</div>
          <p className="mb-2 mt-6 text-sm text-muted">Inquiry statuses</p>
          <div className="flex flex-wrap gap-2">{Object.keys(INQUIRY_STATUS).map((s) => <StatusBadge key={s} kind="inquiry" status={s} />)}</div>
        </Block>

        <Block title="Table">
          <Table caption="Example bookings table">
            <THead><TR><TH>Reference</TH><TH>Customer</TH><TH>Status</TH><TH className="text-right">Seats</TH></TR></THead>
            <TBody>
              <TR><TD>EXAMPLE-0001</TD><TD>Sample customer</TD><TD><StatusBadge kind="inquiry" status="pending_review" /></TD><TD className="text-right">2</TD></TR>
              <TR><TD>EXAMPLE-0002</TD><TD>Sample customer</TD><TD><StatusBadge kind="inquiry" status="confirmed" /></TD><TD className="text-right">4</TD></TR>
            </TBody>
          </Table>
        </Block>

        <Block title="Modal and dropdown"><InteractiveDemo /></Block>

        <Block title="Loading, empty and error states">
          <div className="mb-8 flex items-center gap-6"><Spinner /><Skeleton className="h-4 w-48" /><Skeleton className="h-10 w-32" /></div>
          <div className="grid gap-6 lg:grid-cols-2">
            <EmptyState title="No upcoming tours" description="New departures will appear here once they are published." action={<Button variant="secondary">Plan a custom trip</Button>} />
            <ErrorState description="We could not load tours. Please try again." action={<Button variant="secondary">Retry</Button>} />
          </div>
        </Block>

        <Block title="Responsive breakpoints">
          <Table caption="Breakpoints">
            <THead><TR><TH>Name</TH><TH>Min width</TH><TH>Typical use</TH></TR></THead>
            <TBody>
              <TR><TD>base</TD><TD>0</TD><TD>Phones, single column</TD></TR>
              <TR><TD>sm</TD><TD>640px</TD><TD>Large phones, two columns</TD></TR>
              <TR><TD>md</TD><TD>768px</TD><TD>Tablets</TD></TR>
              <TR><TD>lg</TD><TD>1024px</TD><TD>Inline navigation, three columns</TD></TR>
              <TR><TD>xl</TD><TD>1280px</TD><TD>Desktop</TD></TR>
            </TBody>
          </Table>
        </Block>

        <SectionHeading eyebrow="Example" title="Section heading" description="Eyebrow, title and supporting text pattern used on the homepage." className="mt-6" />
      </Container>
    </main>
  );
}
