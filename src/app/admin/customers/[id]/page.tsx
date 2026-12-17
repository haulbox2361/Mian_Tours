import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink, EmptyState, StatusBadge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { whatsappLink } from "@/lib/whatsapp";
import { getCustomerDetail } from "@/server/admin/customers-admin";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Customer" };
const day = (d: Date) => formatDate(d.toISOString().slice(0, 10));
const money = (m: number | null, c: string) => (m === null ? "—" : formatMoney(m, c.trim()));

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getCustomerDetail(await getAdminActor(), id);
  if (!data) notFound();
  const { customer: c, inquiries, quotations, bookings } = data;
  const wa = whatsappLink(c.whatsappNumber ?? c.phone);
  return (
    <>
      <PageHeader title={c.fullName} description={`Customer since ${day(c.createdAt)}`}
        actions={<><ButtonLink href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} variant="secondary" size="sm">Call</ButtonLink>{wa && <ButtonLink href={wa} variant="secondary" size="sm">WhatsApp</ButtonLink>}{c.email && <ButtonLink href={`mailto:${c.email}`} variant="secondary" size="sm">Email</ButtonLink>}</>} />
      <dl className="mb-8 grid max-w-3xl gap-4 rounded-lg border border-border bg-surface p-5 text-sm sm:grid-cols-3">
        <div><dt className="text-muted">Phone</dt><dd className="font-medium">{c.phone}</dd></div>
        <div><dt className="text-muted">WhatsApp</dt><dd className="font-medium">{c.whatsappNumber ?? "Same as phone"}</dd></div>
        <div><dt className="text-muted">Email</dt><dd className="break-all font-medium">{c.email ?? "—"}</dd></div>
      </dl>

      <h2 className="mb-3 text-lg font-semibold">Custom inquiries ({inquiries.length})</h2>
      {inquiries.length === 0 ? <EmptyState title="No custom inquiries" /> : (
        <Table caption="Custom inquiries" className="mb-8">
          <THead><tr><TH>Reference</TH><TH>Travel dates</TH><TH className="text-right">Estimate</TH><TH>Status</TH></tr></THead>
          <TBody>{inquiries.map((i) => (
            <TR key={i.id}><TD><Link href={`/admin/inquiries/${i.id}`} className="font-medium text-brand hover:underline">{i.reference}</Link><div className="text-xs text-muted">{day(i.createdAt)}</div></TD>
              <TD>{formatDate(i.departureDate)} – {formatDate(i.returnDate)}</TD><TD className="text-right tabular-nums">{money(i.totalMinor, i.currencyCode)}</TD><TD><StatusBadge kind="inquiry" status={i.status} /></TD></TR>
          ))}</TBody>
        </Table>
      )}

      <h2 className="mb-3 text-lg font-semibold">Quotations ({quotations.length})</h2>
      {quotations.length === 0 ? <EmptyState title="No quotations" /> : (
        <Table caption="Quotations" className="mb-8">
          <THead><tr><TH>Reference</TH><TH>Created</TH><TH className="text-right">Total</TH><TH>Status</TH></tr></THead>
          <TBody>{quotations.map((q) => (
            <TR key={q.id}><TD><Link href={`/admin/quotations/${q.id}`} className="font-medium text-brand hover:underline">{q.reference}</Link></TD>
              <TD>{day(q.createdAt)}</TD><TD className="text-right tabular-nums">{money(q.totalMinor, q.currencyCode)}</TD><TD><StatusBadge kind="quotation" status={q.status} /></TD></TR>
          ))}</TBody>
        </Table>
      )}

      <h2 className="mb-3 text-lg font-semibold">Group tour bookings ({bookings.length})</h2>
      {bookings.length === 0 ? <EmptyState title="No group bookings" /> : (
        <Table caption="Group tour bookings">
          <THead><tr><TH>Reference</TH><TH>Tour</TH><TH>Seats</TH><TH className="text-right">Total</TH><TH>Status</TH></tr></THead>
          <TBody>{bookings.map((b) => (
            <TR key={b.id}><TD><Link href={`/admin/bookings/${b.id}`} className="font-medium text-brand hover:underline">{b.reference}</Link><div className="text-xs text-muted">{day(b.createdAt)}</div></TD>
              <TD><Link href={`/admin/tours/${b.tourId}`} className="hover:underline">{b.tourTitle}</Link><div className="text-xs text-muted">{formatDate(b.departureDate)}</div></TD>
              <TD className="tabular-nums">{b.seats}</TD><TD className="text-right tabular-nums">{money(b.totalMinor, b.currencyCode)}</TD><TD><StatusBadge kind="inquiry" status={b.status} /></TD></TR>
          ))}</TBody>
        </Table>
      )}
    </>
  );
}
