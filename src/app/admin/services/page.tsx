import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatMoney, titleCase } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listServicesAdmin } from "@/server/admin/services-admin";
import { toggleServiceAction } from "./actions";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.slice(0, 100) ?? "";
  const actor = await getAdminActor();
  const rows = await listServicesAdmin(actor, { q });
  return (
    <>
      <PageHeader title="Additional services" description="Meals, guides, sightseeing and other extras customers can add to a custom trip."
        actions={<WriteOnly><ButtonLink href="/admin/services/new" size="sm">Add service</ButtonLink></WriteOnly>} />
      <form method="get" action="/admin/services" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="min-w-64 flex-1 text-sm font-medium">Search<Input name="q" defaultValue={q} className="mt-1" /></label>
        <Button type="submit">Search</Button>{q && <ButtonLink href="/admin/services" variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No services found" description={q ? "Try a different search." : "Add your first service."} /> : (
        <Table caption="Services">
          <THead><tr><TH>Service</TH><TH>Category</TH><TH>Where</TH><TH className="text-right">Base price</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rows.map((s) => (
              <TR key={s.id}>
                <TD><Link href={`/admin/services/${s.id}`} className="font-medium text-brand hover:underline">{s.name}</Link>{s.isSample && <span className="ml-2 text-xs text-muted">sample</span>}</TD>
                <TD>{titleCase(s.category)}</TD>
                <TD className="text-muted">{s.destinationName ?? "All destinations"}</TD>
                <TD className="text-right tabular-nums">{s.baseRateMinor === null ? <span className="text-warning">Not set</span> : <>{formatMoney(s.baseRateMinor, s.baseRateCurrency?.trim() ?? "PKR")}<div className="text-xs text-muted">{titleCase(s.pricingUnit)}{s.seasonalRateCount ? ` · ${s.seasonalRateCount} seasonal` : ""}</div></>}</TD>
                <TD><Badge tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Active" : "Hidden"}</Badge></TD>
                <TD className="text-right"><ActionButton label={s.isActive ? "Hide" : "Show"} action={toggleServiceAction.bind(null, s.id, !s.isActive)} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
