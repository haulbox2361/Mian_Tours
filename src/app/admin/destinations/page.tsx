import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";
import { listDestinationsAdmin } from "@/server/admin/destinations-admin";
import { publishDestinationAction } from "./actions";

export const metadata: Metadata = { title: "Destinations" };

export default async function DestinationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.slice(0, 100) ?? "";
  const actor = await getAdminActor();
  const rows = await listDestinationsAdmin(actor, { q });
  return (
    <>
      <PageHeader title="Destinations" description="Places customers can visit and add to a custom trip. Only published destinations appear on the website and in the trip planner."
        actions={<WriteOnly><ButtonLink href="/admin/destinations/new" size="sm">Add destination</ButtonLink></WriteOnly>} />
      <form method="get" action="/admin/destinations" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="min-w-64 flex-1 text-sm font-medium">Search<Input name="q" defaultValue={q} placeholder="Name or URL name" className="mt-1" /></label>
        <Button type="submit">Search</Button>{q && <ButtonLink href="/admin/destinations" variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No destinations found" description={q ? "Try a different search." : "Add your first destination."} /> : (
        <Table caption="Destinations">
          <THead><tr><TH>Name</TH><TH>Region</TH><TH>Photos</TH><TH>Activities</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rows.map((d) => (
              <TR key={d.id}>
                <TD><Link href={`/admin/destinations/${d.id}`} className="font-medium text-brand hover:underline">{d.name}</Link>{d.isSample && <span className="ml-2 text-xs text-muted">sample</span>}<div className="text-xs text-muted">/{d.slug}</div></TD>
                <TD className="text-muted">{d.regionName ?? "—"}</TD>
                <TD className="tabular-nums">{d.photoCount}</TD>
                <TD className="tabular-nums">{d.activityCount}</TD>
                <TD><div className="flex flex-wrap gap-1"><Badge tone={d.isPublished ? "success" : "neutral"}>{d.isPublished ? "Published" : "Hidden"}</Badge>{d.isFeatured && <Badge tone="brand">Featured</Badge>}</div></TD>
                <TD className="text-right"><ActionButton label={d.isPublished ? "Unpublish" : "Publish"} confirm={d.isPublished ? "Hide this destination from the website?" : undefined} action={publishDestinationAction.bind(null, d.id, !d.isPublished)} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
