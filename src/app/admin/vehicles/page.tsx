import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { titleCase } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listVehiclesAdmin } from "@/server/admin/vehicles-admin";
import { toggleVehicleAction } from "./actions";

export const metadata: Metadata = { title: "Transportation" };

export default async function VehiclesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.slice(0, 100) ?? "";
  const actor = await getAdminActor();
  const rows = await listVehiclesAdmin(actor, { q });
  return (
    <>
      <PageHeader title="Transportation" description="Vehicles offered in custom trips, with their rates. Vehicles priced per kilometre or on request are quoted by staff."
        actions={<WriteOnly><ButtonLink href="/admin/vehicles/new" size="sm">Add vehicle</ButtonLink></WriteOnly>} />
      <form method="get" action="/admin/vehicles" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="min-w-64 flex-1 text-sm font-medium">Search<Input name="q" defaultValue={q} className="mt-1" /></label>
        <Button type="submit">Search</Button>{q && <ButtonLink href="/admin/vehicles" variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No vehicles found" description={q ? "Try a different search." : "Add your first vehicle."} /> : (
        <Table caption="Vehicles">
          <THead><tr><TH>Vehicle</TH><TH>Type</TH><TH>Passengers</TH><TH>Rates</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rows.map((v) => (
              <TR key={v.id}>
                <TD><Link href={`/admin/vehicles/${v.id}`} className="font-medium text-brand hover:underline">{v.name}</Link>{v.isSample && <span className="ml-2 text-xs text-muted">sample</span>}</TD>
                <TD>{titleCase(v.vehicleType)}</TD>
                <TD className="tabular-nums">{v.passengerCapacity}</TD>
                <TD className="tabular-nums">{v.rateCount === 0 ? <span className="text-warning">None</span> : v.rateCount}</TD>
                <TD><div className="flex flex-wrap gap-1"><Badge tone={v.isActive ? "success" : "neutral"}>{v.isActive ? "Active" : "Hidden"}</Badge>{v.isActive && !v.isAvailable && <Badge tone="warning">Unavailable</Badge>}</div></TD>
                <TD className="text-right"><ActionButton label={v.isAvailable ? "Mark unavailable" : "Mark available"} action={toggleVehicleAction.bind(null, v.id, "isAvailable", !v.isAvailable)} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
