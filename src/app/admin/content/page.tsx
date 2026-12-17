import type { Metadata } from "next";
import Link from "next/link";
import { WriteOnly } from "@/components/admin/access";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, ButtonLink, EmptyState, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { listContentBlocksAdmin, listFaqsAdmin, listTestimonialsAdmin } from "@/server/admin/content-admin";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Website content" };

const status = (row: { isPublished: boolean; isSample: boolean } | null) => (
  <Badge tone={row?.isPublished ? (row.isSample ? "warning" : "success") : "neutral"}>{!row ? "Empty" : row.isSample ? "Sample" : row.isPublished ? "Published" : "Hidden"}</Badge>
);

export default async function ContentPage() {
  const actor = await getAdminActor();
  const [blocks, faqRows, people] = await Promise.all([listContentBlocksAdmin(actor), listFaqsAdmin(actor), listTestimonialsAdmin(actor)]);
  const groups = [
    { title: "Questions (FAQs)", base: "faqs", add: "Add question", rows: faqRows.map((r) => ({ ...r, name: r.question })) },
    { title: "Testimonials", base: "testimonials", add: "Add testimonial", rows: people.map((r) => ({ ...r, name: r.customerName })) },
  ];
  const link = "font-medium text-brand hover:underline";
  return (
    <>
      <PageHeader title="Website content" description="Policies, homepage points, questions and testimonials." />
      <Table caption="Pages and homepage blocks">
        <THead><tr><TH>Page or block</TH><TH>Status</TH></tr></THead>
        <TBody>{blocks.map((b) => <TR key={b.key}><TD><Link className={link} href={`/admin/content/${b.key}`}>{b.label}</Link></TD><TD>{status(b.row)}</TD></TR>)}</TBody>
      </Table>
      {groups.map((g) => (
        <section key={g.base} aria-label={g.title} className="mt-10">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{g.title}</h2>
            <WriteOnly><ButtonLink size="sm" href={`/admin/content/${g.base}/new`}>{g.add}</ButtonLink></WriteOnly>
          </div>
          {g.rows.length === 0 ? <EmptyState title="Nothing yet" description="This part of the website stays hidden until you add something." /> : (
            <Table caption={g.title}>
              <THead><tr><TH>Entry</TH><TH>Status</TH></tr></THead>
              <TBody>{g.rows.map((r) => <TR key={r.id}><TD><Link className={link} href={`/admin/content/${g.base}/${r.id}`}>{r.name}</Link></TD><TD>{status(r)}</TD></TR>)}</TBody>
            </Table>
          )}
        </section>
      ))}
    </>
  );
}
