import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, Button, ButtonLink, EmptyState, Input, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { titleCase } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listHotelsAdmin } from "@/server/admin/hotels-admin";
import { listDestinationOptions } from "@/server/admin/lookups";
import { toggleHotelAction } from "./actions";

export const metadata: Metadata = { title: "Hotels" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function HotelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), destinationId = one(sp.destinationId);
  const actor = await getAdminActor();
  const [rows, destinations] = await Promise.all([listHotelsAdmin(actor, { q, destinationId }), listDestinationOptions()]);
  return (
    <>
      <PageHeader title="Hotels" description="Hotels and room types offered in custom trips. Each room type needs a base nightly price, plus optional seasonal prices."
        actions={<WriteOnly><ButtonLink href="/admin/hotels/new" size="sm">Add hotel</ButtonLink></WriteOnly>} />
      <form method="get" action="/admin/hotels" className="mb-6 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[2fr_2fr_auto] sm:items-end">
        <label className="text-sm font-medium">Search<Input name="q" defaultValue={q} placeholder="Hotel or destination" className="mt-1" /></label>
        <label className="text-sm font-medium">Destination<Select name="destinationId" defaultValue={destinationId} className="mt-1"><option value="">All destinations</option>{destinations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></label>
        <div className="flex gap-2"><Button type="submit">Filter</Button><ButtonLink href="/admin/hotels" variant="secondary">Clear</ButtonLink></div>
      </form>
      {rows.length === 0 ? <EmptyState title="No hotels found" description={q || destinationId ? "Try a different search." : "Add your first hotel."} /> : (
        <Table caption="Hotels">
          <THead><tr><TH>Hotel</TH><TH>Destination</TH><TH>Category</TH><TH>Rooms</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rows.map((h) => (
              <TR key={h.id}>
                <TD><Link href={`/admin/hotels/${h.id}`} className="font-medium text-brand hover:underline">{h.name}</Link>{h.isSample && <span className="ml-2 text-xs text-muted">sample</span>}{h.starRating ? <div className="text-xs text-muted">{"★".repeat(h.starRating)}</div> : null}</TD>
                <TD>{h.destinationName}</TD>
                <TD>{titleCase(h.category)}</TD>
                <TD className="tabular-nums">{h.roomTypeCount}{h.unpricedRooms > 0 && <div className="text-xs text-warning">{h.unpricedRooms} without a base price</div>}</TD>
                <TD><Badge tone={h.isActive ? "success" : "neutral"}>{h.isActive ? "Active" : "Hidden"}</Badge></TD>
                <TD className="text-right"><ActionButton label={h.isActive ? "Hide" : "Show"} action={toggleHotelAction.bind(null, h.id, !h.isActive)} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
