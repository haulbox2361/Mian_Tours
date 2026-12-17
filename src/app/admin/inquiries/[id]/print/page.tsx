import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InquirySummary } from "@/components/admin/inquiry-summary";
import { PrintButton } from "@/components/admin/print-button";
import { ButtonLink, statusMeta } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";
import { getInquiryDetail } from "@/server/admin/inquiry-admin";
import { getSiteSettings } from "@/server/public/settings";

export const metadata: Metadata = { title: "Inquiry (print)" };

export default async function PrintInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const [d, site] = await Promise.all([getInquiryDetail(actor, id), getSiteSettings()]);
  if (!d) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex gap-2 print:hidden"><PrintButton label="Print this inquiry" /><ButtonLink href={`/admin/inquiries/${d.inquiry.id}`} variant="ghost" size="sm">← Back</ButtonLink></div>
      <header className="mb-4 border-b border-border pb-3">
        <p className="text-sm text-muted">{site.companyName}</p>
        <h1 className="text-2xl font-semibold">Trip inquiry {d.inquiry.reference}</h1>
        <p className="text-sm text-muted">Status: {statusMeta("inquiry", d.inquiry.status).label}. Internal document, not for customers.</p>
      </header>
      <InquirySummary d={d} />
      {d.notes.length > 0 && (
        <section className="mt-5 print:break-inside-avoid"><h2 className="mb-2 text-base font-semibold">Internal notes</h2>
          <ul className="space-y-2 text-sm">{d.notes.map((n) => <li key={n.id} className="whitespace-pre-wrap">{n.body} <span className="text-xs text-muted">({n.createdAt.toISOString().slice(0, 10)})</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}
