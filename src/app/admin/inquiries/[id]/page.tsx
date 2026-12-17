import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { InquirySummary, Section } from "@/components/admin/inquiry-summary";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink, StatusBadge, statusMeta } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { INQUIRY_TRANSITIONS, isOpenInquiry, type InquiryStatus } from "@/lib/inquiry-status";
import { whatsappLink } from "@/lib/whatsapp";
import { StaffWhatsapp } from "@/components/admin/staff-whatsapp";
import { AssignForm } from "@/components/admin/assign-form";
import { listAssignees } from "@/server/admin/assignment";
import { seesAllWork } from "@/server/admin/scope";
import { getAdminActor } from "@/server/admin/guard";
import { getInquiryDetail } from "@/server/admin/inquiry-admin";
import { getSiteSettings } from "@/server/public/settings";
import { createQuotationAction } from "../../quotations/actions";
import { assignInquiryAction, addNoteAction, changeStatusAction } from "../actions";
import { NOTE_FIELDS, STATUS_FIELDS } from "../fields";

export const metadata: Metadata = { title: "Inquiry" };

export default async function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const [d, site] = await Promise.all([getInquiryDetail(actor, id), getSiteSettings()]);
  if (!d) notFound();
  const people = seesAllWork(actor) ? await listAssignees(actor) : null;
  const { inquiry: i, customer: c } = d;
  const next = INQUIRY_TRANSITIONS[i.status as InquiryStatus] ?? [];
  const statusFields = STATUS_FIELDS.map((f) => (f.name === "status" ? { ...f, options: next.map((s) => ({ value: s, label: statusMeta("inquiry", s).label })) } : f));
  const wa = whatsappLink(c.whatsappNumber ?? c.phone, `Hello ${c.fullName}, this is ${site.companyName} about your trip inquiry ${i.reference}.`);
  return (
    <>
      <PageHeader title={i.reference} description={`${c.fullName} · ${d.places.map((p) => p.destinationNameSnapshot).join(" → ")}`}
        actions={<><StatusBadge kind="inquiry" status={i.status} /><ButtonLink href={`/admin/inquiries/${i.id}/print`} variant="secondary" size="sm">Print view</ButtonLink><ButtonLink href="/admin/inquiries" variant="ghost" size="sm">← All inquiries</ButtonLink></>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <InquirySummary d={d} />
          <Section title="Quotations">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {d.quotations.some((q) => q.status === "draft") ? (
                <ButtonLink href={`/admin/quotations/${d.quotations.find((q) => q.status === "draft")!.id}`} size="sm">Continue draft quotation</ButtonLink>
              ) : isOpenInquiry(i.status) ? (
                <ActionButton action={createQuotationAction.bind(null, i.id)} label={d.quotations.length === 0 ? "Create quotation" : "Create revision"} variant="primary" />
              ) : null}
              {d.quotations.length === 0 && isOpenInquiry(i.status) && <span className="text-xs text-muted">Starts from the estimate the customer saw. You then price anything marked “to be confirmed”.</span>}
            </div>
            {d.quotations.length === 0 ? <p className="text-sm text-muted">No quotation has been prepared yet.</p> : (
              <ul className="divide-y divide-border text-sm">
                {d.quotations.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/admin/quotations/${q.id}`} className="font-medium text-brand hover:underline">{q.reference} · v{q.version}</Link>
                    <span className="flex items-center gap-2"><StatusBadge kind="quotation" status={q.status} /><span className="tabular-nums">{formatMoney(q.totalMinor, q.currencyCode)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Activity">
            {d.activity.length === 0 ? <p className="text-sm text-muted">Nothing recorded yet.</p> : (
              <ol className="space-y-2 text-sm">
                {d.activity.map((a) => <li key={a.id} className="flex flex-wrap gap-x-3"><time className="text-muted tabular-nums">{a.createdAt.toISOString().slice(0, 16).replace("T", " ")}</time><span>{a.summary ?? a.action}</span><span className="text-muted">— {a.actorLabel ?? "system"}</span></li>)}
              </ol>
            )}
          </Section>
        </div>

        <aside className="space-y-5">
          {people && <section aria-label="Assignment" className="rounded-lg border border-border bg-surface p-5"><AssignForm key={i.assignedTo ?? "none"} current={i.assignedTo} people={people} action={assignInquiryAction.bind(null, i.id)} /></section>}
          <Section title="Contact customer">
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} variant="secondary" size="sm">Call</ButtonLink>
              {wa && <ButtonLink href={wa} variant="secondary" size="sm" target="_blank" rel="noopener noreferrer">WhatsApp</ButtonLink>}
              {c.email && <ButtonLink href={`mailto:${c.email}?subject=${encodeURIComponent(`Your trip inquiry ${i.reference}`)}`} variant="secondary" size="sm">Email</ButtonLink>}
            </div>
            <StaffWhatsapp number={c.whatsappNumber ?? c.phone} data={{ companyName: site.companyName, customerName: c.fullName, reference: i.reference, what: "trip inquiry", status: i.status }} />
            <p className="mt-2 text-xs text-muted">Opening a chat or call does not change the inquiry status. Update it below once you have been in touch.</p>
          </Section>
          <Section title="Status">
            {next.length === 0 ? <p className="text-sm text-muted">This inquiry is {statusMeta("inquiry", i.status).label.toLowerCase()} and cannot be changed.</p>
              : <AdminForm key={i.status} fields={statusFields} initial={{ status: "" }} action={changeStatusAction.bind(null, i.id)} submitLabel="Update status" successMessage="Status updated." />}
          </Section>
          <Section title="Internal notes">
            <AdminForm fields={NOTE_FIELDS} action={addNoteAction.bind(null, i.id)} submitLabel="Add note" resetOnSuccess />
            {d.notes.length > 0 && (
              <ul className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
                {d.notes.map((n) => <li key={n.id}><p className="whitespace-pre-wrap">{n.body}</p><time className="text-xs text-muted">{n.createdAt.toISOString().slice(0, 16).replace("T", " ")}</time></li>)}
              </ul>
            )}
          </Section>
          {d.otherInquiries.length > 0 && (
            <Section title="Other inquiries from this customer">
              <ul className="space-y-1 text-sm">{d.otherInquiries.map((o) => <li key={o.id} className="flex justify-between gap-2"><Link href={`/admin/inquiries/${o.id}`} className="text-brand hover:underline">{o.reference}</Link><StatusBadge kind="inquiry" status={o.status} /></li>)}</ul>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
