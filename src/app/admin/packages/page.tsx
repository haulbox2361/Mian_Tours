import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listPackagesAdmin } from "@/server/admin/packages-admin";
import { publishPackageAction } from "./actions";

export const metadata: Metadata = { title: "Tour packages" };

export default async function PackagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.slice(0, 100) ?? "";
  const rows = await listPackagesAdmin(await getAdminActor(), { q });
  return (
    <>
      <PageHeader title="Tour packages" description="Ready-made itineraries shown on the Packages pages. A package needs at least one destination before it can be published."
        actions={<WriteOnly><ButtonLink href="/admin/packages/new" size="sm">Add package</ButtonLink></WriteOnly>} />
      <form method="get" action="/admin/packages" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="min-w-64 flex-1 text-sm font-medium">Search<Input name="q" defaultValue={q} placeholder="Title or URL name" className="mt-1" /></label>
        <Button type="submit">Search</Button>{q && <ButtonLink href="/admin/packages" variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No packages found" description={q ? "Try a different search." : "Add your first package."} /> : (
        <Table caption="Tour packages">
          <THead><tr><TH>Package</TH><TH>Length</TH><TH>From</TH><TH>Destinations</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rows.map((p) => (
              <TR key={p.id}>
                <TD><Link href={`/admin/packages/${p.id}`} className="font-medium text-brand hover:underline">{p.title}</Link>{p.isSample && <span className="ml-2 text-xs text-muted">sample</span>}<div className="text-xs text-muted">/{p.slug}</div></TD>
                <TD className="tabular-nums">{p.durationDays}D / {p.durationNights}N</TD>
                <TD className="tabular-nums">{p.startingPriceMinor === null ? <span className="text-muted">On request</span> : formatMoney(p.startingPriceMinor, p.currencyCode.trim())}</TD>
                <TD className="tabular-nums">{p.destinationCount}</TD>
                <TD><div className="flex flex-wrap gap-1"><Badge tone={p.isPublished ? "success" : "neutral"}>{p.isPublished ? "Published" : "Hidden"}</Badge>{p.isFeatured && <Badge tone="brand">Featured</Badge>}</div></TD>
                <TD className="text-right"><ActionButton label={p.isPublished ? "Unpublish" : "Publish"} confirm={p.isPublished ? "Hide this package from the website?" : undefined} action={publishPackageAction.bind(null, p.id, !p.isPublished)} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
