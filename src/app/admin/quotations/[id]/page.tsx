import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/confirm-button";
import { Section } from "@/components/admin/inquiry-summary";
import { PageHeader } from "@/components/admin/page-header";
import { QuotationEditor, type EditorLine } from "@/components/admin/quotation-editor";
import { ButtonLink, StatusBadge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatDateRange, formatMoney } from "@/lib/format";
import { QUOTE_CATEGORIES, QUOTE_CATEGORY_LABEL, type QuoteCategory } from "@/lib/quotation";
import { getAdminActor } from "@/server/admin/guard";
import { getQuotation, getQuotationShare } from "@/server/admin/quotations";
import { createQuotationAction, quotationOutcomeAction } from "../actions";

export const metadata: Metadata = { title: "Quotation" };

export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const d = await getQuotation(actor, id);
  if (!d) notFound();
  const { quotation: q, inquiry: i, customer: c } = d;
  const share = await getQuotationShare(actor, id);
  const cur = q.currencyCode;
  const isDraft = q.status === "draft";
  const hasDraft = d.versions.some((v) => v.status === "draft");
  const initialLines: EditorLine[] = d.lines.map((l) => ({ category: l.category as QuoteCategory, description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, percentBp: l.percentBp }));
  const pdfHref = `/admin/quotations/${q.id}/pdf`;

  return (
    <>
      <PageHeader title={q.reference} description={`${c.fullName} · ${d.places.map((p) => p.destinationNameSnapshot).join(" → ")}`}
        actions={<><StatusBadge kind="quotation" status={q.status} /><ButtonLink href={`/admin/inquiries/${i.id}`} variant="secondary" size="sm">Inquiry {i.reference}</ButtonLink><ButtonLink href="/admin/quotations" variant="ghost" size="sm">← All quotations</ButtonLink></>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="space-y-5">
          {isDraft ? (
            <Section title="Edit draft">
              <p className="mb-4 text-sm text-muted">Items the customer chose are listed with their prices. Items marked “price to be confirmed” need a price before the quotation can be sent.</p>
              <QuotationEditor id={q.id} currency={cur} initial={{ lines: initialLines, notes: q.notes ?? "", validUntil: q.validUntil ?? "" }} shareUrl={share.url} pdfHref={pdfHref} />
            </Section>
          ) : (
            <Section title="Quotation (frozen)">
              <p className="mb-4 text-sm text-muted">A sent quotation can no longer be edited, so what the customer was told never changes. To change it, create a revision.</p>
              <Table caption="Quotation lines">
                <THead><tr><TH>Item</TH><TH className="text-right">Qty</TH><TH className="text-right">Unit price</TH><TH className="text-right">Amount</TH></tr></THead>
                <TBody>
                  {QUOTE_CATEGORIES.flatMap((cat) => d.lines.filter((l) => l.category === cat).map((l) => (
                    <TR key={l.id}>
                      <TD>{l.description}<div className="text-xs text-muted">{QUOTE_CATEGORY_LABEL[cat]}{l.percentBp !== null ? ` · ${l.percentBp / 100}%` : ""}</div></TD>
                      <TD className="text-right tabular-nums">{l.percentBp === null ? l.quantity : "—"}</TD>
                      <TD className="text-right tabular-nums">{l.percentBp === null ? formatMoney(l.unitPriceMinor, cur) : "—"}</TD>
                      <TD className="text-right tabular-nums">{cat === "discount" ? "−" : ""}{formatMoney(l.totalMinor, cur)}</TD>
                    </TR>
                  )))}
                </TBody>
              </Table>
              <dl className="ml-auto mt-4 max-w-xs space-y-1.5 text-sm tabular-nums">
                <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatMoney(q.subtotalMinor, cur)}</dd></div>
                {q.discountMinor > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>−{formatMoney(q.discountMinor, cur)}</dd></div>}
                {q.taxMinor > 0 && <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd>{formatMoney(q.taxMinor, cur)}</dd></div>}
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd>{formatMoney(q.totalMinor, cur)}</dd></div>
              </dl>
              {q.notes && <div className="mt-4 border-t border-border pt-4 text-sm"><h3 className="font-medium">Notes</h3><p className="mt-1 whitespace-pre-wrap">{q.notes}</p></div>}
            </Section>
          )}
        </div>

        <aside className="space-y-5">
          <Section title="Trip">
            <dl className="space-y-1.5 text-sm">
              <div><dt className="text-muted">Customer</dt><dd>{c.fullName} · {c.phone}</dd></div>
              <div><dt className="text-muted">Dates</dt><dd>{formatDateRange(i.departureDate, i.returnDate)} · {i.adults + i.children} traveller{i.adults + i.children === 1 ? "" : "s"}</dd></div>
              {q.validUntil && <div><dt className="text-muted">Valid until</dt><dd>{formatDate(q.validUntil)}</dd></div>}
              {q.sentAt && <div><dt className="text-muted">Marked as sent</dt><dd>{q.sentAt.toISOString().slice(0, 16).replace("T", " ")}</dd></div>}
            </dl>
          </Section>
          {!isDraft && (
            <Section title="Share">
              <div className="flex flex-wrap gap-2">
                <ButtonLink href={pdfHref} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm">Download PDF</ButtonLink>
                {share.url && <ButtonLink href={share.url} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm">Send on WhatsApp</ButtonLink>}
              </div>
              <p className="mt-2 text-xs text-muted">Opening WhatsApp or the PDF does not change the quotation.</p>
            </Section>
          )}
          {q.status === "sent" && (
            <Section title="Customer's answer">
              <div className="flex flex-wrap gap-2">
                <ActionButton action={quotationOutcomeAction.bind(null, q.id, "accepted")} label="Accepted" confirm="Record that the customer accepted?" variant="primary" />
                <ActionButton action={quotationOutcomeAction.bind(null, q.id, "rejected")} label="Declined" confirm="Record that the customer declined?" />
                <ActionButton action={quotationOutcomeAction.bind(null, q.id, "expired")} label="Expired" confirm="Mark this quotation as expired?" />
              </div>
              <p className="mt-2 text-xs text-muted">Accepting does not confirm the booking. Confirm the inquiry separately once payment is arranged.</p>
            </Section>
          )}
          {!isDraft && !hasDraft && (
            <Section title="Revision">
              <ActionButton action={createQuotationAction.bind(null, i.id)} label="Create revision" variant="secondary" />
              <p className="mt-2 text-xs text-muted">Starts a new draft from this version. The sent one stays as it was.</p>
            </Section>
          )}
          <Section title="Versions">
            <ul className="space-y-1 text-sm">
              {d.versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2">
                  {v.id === q.id ? <span className="font-medium">{v.reference} (this one)</span> : <Link href={`/admin/quotations/${v.id}`} className="text-brand hover:underline">{v.reference}</Link>}
                  <span className="flex items-center gap-2"><StatusBadge kind="quotation" status={v.status} /><span className="tabular-nums">{formatMoney(v.totalMinor, cur)}</span></span>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </>
  );
}
