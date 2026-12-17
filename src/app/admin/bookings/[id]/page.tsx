import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink, StatusBadge } from "@/components/ui";
import type { FieldDef } from "@/lib/admin-form";
import { formatDateRange, formatMoney } from "@/lib/format";
import { BOOKING_TRANSITIONS } from "@/lib/tour-status";
import { whatsappLink } from "@/lib/whatsapp";
import { StaffWhatsapp } from "@/components/admin/staff-whatsapp";
import { getBookingDetail } from "@/server/admin/booking-admin";
import { AssignForm } from "@/components/admin/assign-form";
import { listAssignees } from "@/server/admin/assignment";
import { seesAllWork } from "@/server/admin/scope";
import { getAdminActor } from "@/server/admin/guard";
import { getSiteSettings } from "@/server/public/settings";
import { assignBookingAction, bookingNoteAction, bookingStatusAction } from "../actions";

export const metadata: Metadata = { title: "Booking" };
const NOTE_FIELDS: FieldDef[] = [{ name: "note", label: "Add an internal note", type: "textarea", rows: 3, required: true, hint: "Only staff can see notes. Customers never do." }];
const VERB: Record<string, string> = { contacted: "Mark as contacted", pending: "Back to pending", confirmed: "Confirm seats", cancelled: "Cancel booking", completed: "Mark as completed" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-lg border border-border bg-surface p-5"><h2 className="mb-3 text-base font-semibold">{title}</h2>{children}</section>;
}
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const [d, site] = await Promise.all([getBookingDetail(actor, id), getSiteSettings()]);
  if (!d) notFound();
  const people = seesAllWork(actor) ? await listAssignees(actor) : null;
  const { booking: b, customer: c, tour: t } = d;
  const wa = whatsappLink(c.whatsappNumber ?? c.phone, `Hello ${c.fullName}, this is ${site.companyName} about your booking ${b.reference} for ${t.title}.`);
  const next = BOOKING_TRANSITIONS[b.status] ?? [];
  const cur = b.currencyCode.trim();

  return (
    <>
      <PageHeader title={b.reference} description={`${t.title} · ${formatDateRange(t.departureDate, t.returnDate)}`} actions={<StatusBadge kind="inquiry" status={b.status} />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <Section title="Booking">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">Tour</dt><dd><Link href={`/admin/tours/${t.id}`} className="text-brand hover:underline">{t.title}</Link></dd></div>
              <div><dt className="text-muted">Received</dt><dd>{stamp(b.createdAt)}</dd></div>
              <div><dt className="text-muted">Seats</dt><dd>{b.seats} ({b.adults} adult{b.adults === 1 ? "" : "s"}{b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""})</dd></div>
              <div><dt className="text-muted">Total quoted to the customer</dt><dd className="tabular-nums">{formatMoney(b.totalMinor, cur)}</dd></div>
              <div><dt className="text-muted">Seats left on this tour</dt><dd>{d.seatsLeft} of {t.totalSeats}</dd></div>
              {b.confirmedAt && <div><dt className="text-muted">Confirmed</dt><dd>{stamp(b.confirmedAt)}</dd></div>}
              {b.cancelledAt && <div><dt className="text-muted">Cancelled</dt><dd>{stamp(b.cancelledAt)}</dd></div>}
            </dl>
            {b.specialRequirements && <div className="mt-4 border-t border-border pt-3 text-sm"><p className="text-muted">Special requirements</p><p className="whitespace-pre-wrap">{b.specialRequirements}</p></div>}
          </Section>
          <Section title="Activity">
            {d.activity.length === 0 ? <p className="text-sm text-muted">Nothing recorded yet.</p> : (
              <ol className="space-y-2 text-sm">
                {d.activity.map((a) => <li key={a.id} className="flex flex-wrap gap-x-3"><time className="tabular-nums text-muted">{stamp(a.createdAt)}</time><span>{a.summary ?? a.action}</span><span className="text-muted">— {a.actorLabel ?? "system"}</span></li>)}
              </ol>
            )}
          </Section>
        </div>
        <aside className="space-y-5">
          {people && <section aria-label="Assignment" className="rounded-lg border border-border bg-surface p-5"><AssignForm key={b.assignedTo ?? "none"} current={b.assignedTo} people={people} action={assignBookingAction.bind(null, b.id)} /></section>}
          <Section title="Customer">
            <dl className="space-y-1 text-sm">
              <div><dt className="sr-only">Name</dt><dd className="font-medium">{c.fullName}</dd></div>
              <div><dt className="sr-only">Phone</dt><dd>{c.phone}</dd></div>
              {c.email && <div><dt className="sr-only">Email</dt><dd>{c.email}</dd></div>}
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <ButtonLink href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} variant="secondary" size="sm">Call</ButtonLink>
              {wa && <ButtonLink href={wa} variant="secondary" size="sm" target="_blank" rel="noopener noreferrer">WhatsApp</ButtonLink>}
              {c.email && <ButtonLink href={`mailto:${c.email}?subject=${encodeURIComponent(`Your booking ${b.reference}`)}`} variant="secondary" size="sm">Email</ButtonLink>}
            </div>
            <StaffWhatsapp number={c.whatsappNumber ?? c.phone} data={{ companyName: site.companyName, customerName: c.fullName, reference: b.reference, what: "group tour reservation", tourTitle: t.title, status: b.status }} />
            <p className="mt-2 text-xs text-muted">Opening a chat or call does not change the booking status.</p>
          </Section>
          <Section title="Status">
            {next.length === 0 ? <p className="text-sm text-muted">This booking is {b.status} and cannot be changed.</p> : (
              <div className="flex flex-wrap gap-2">
                {next.map((s) => <ActionButton key={s} label={VERB[s] ?? s} variant={s === "confirmed" ? "primary" : s === "cancelled" ? "ghost" : "secondary"}
                  confirm={s === "confirmed" ? `Confirm ${b.seats} seat(s)? ${d.seatsLeft} left.` : s === "cancelled" ? "Cancel this booking? This cannot be undone." : s === "completed" ? "Mark as completed?" : undefined}
                  action={bookingStatusAction.bind(null, b.id, s)} />)}
              </div>
            )}
          </Section>
          <Section title="Internal notes">
            <AdminForm fields={NOTE_FIELDS} action={bookingNoteAction.bind(null, b.id)} submitLabel="Add note" resetOnSuccess />
            {d.notes.length > 0 && <ul className="mt-4 space-y-3 border-t border-border pt-4 text-sm">{d.notes.map((n) => <li key={n.id}><p className="whitespace-pre-wrap">{n.body}</p><time className="text-xs text-muted">{stamp(n.createdAt)}</time></li>)}</ul>}
          </Section>
        </aside>
      </div>
    </>
  );
}
