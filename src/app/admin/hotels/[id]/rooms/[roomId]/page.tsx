import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { getRoomTypeAdmin } from "@/server/admin/hotels-admin";
import { listActiveCurrencies, listSeasonOptions } from "@/server/admin/lookups";
import { deleteRateAction, deleteRoomAction, saveRoomAction, setRateAction, toggleRoomAction } from "../../../actions";
import { ROOM_FIELDS, rateDefaults, rateFields, roomInitial } from "../../../fields";

export const metadata: Metadata = { title: "Room type" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function RoomPage({ params }: { params: Promise<{ id: string; roomId: string }> }) {
  const { id, roomId } = await params;
  const actor = await getAdminActor();
  const [room, seasons, currencies] = await Promise.all([getRoomTypeAdmin(actor, id, roomId), listSeasonOptions(), listActiveCurrencies()]);
  if (!room) notFound();
  const fields = rateFields({ seasons: seasons.map((s) => ({ value: s.id, label: `${s.name} (${formatDate(s.startDate)} – ${formatDate(s.endDate)})` })), currencies: currencies.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` })) });
  const hasBase = room.rates.some((r) => r.seasonId === null);

  return (
    <>
      <PageHeader title={room.name} description={`Room type at ${room.hotelName}`} actions={<Badge tone={room.isAvailable ? "success" : "neutral"}>{room.isAvailable ? "Available" : "Unavailable"}</Badge>} />
      <p className="mb-4 text-sm"><Link href={`/admin/hotels/${id}`} className="text-brand hover:underline">← Back to {room.hotelName}</Link></p>

      <section aria-labelledby="rates-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="rates-h" className="mb-1 text-lg font-semibold">Nightly prices</h2>
        <p className="mb-4 text-sm text-muted">The base price applies on nights outside any season. A seasonal price replaces it for nights inside that season. Customers see these in estimates.</p>
        {!hasBase && <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">No base price yet, so this room cannot be priced for dates outside a seasonal rate.</p>}
        {room.rates.length > 0 && (
          <div className="mb-6">
            <Table caption="Nightly prices">
              <THead><tr><TH>Applies to</TH><TH className="text-right">Price / night</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
              <TBody>
                {room.rates.map((r) => (
                  <TR key={r.id}>
                    <TD>{r.seasonId === null ? <span className="font-medium">Base price</span> : <>{r.seasonName}<div className="text-xs text-muted">{r.seasonStart && r.seasonEnd ? `${formatDate(r.seasonStart)} – ${formatDate(r.seasonEnd)}` : ""}</div></>}</TD>
                    <TD className="text-right tabular-nums">{formatMoney(r.priceMinor, r.currencyCode)}</TD>
                    <TD className="text-right"><ActionButton label="Remove" variant="ghost" confirm="Remove this price?" action={deleteRateAction.bind(null, id, roomId, r.id)} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="rounded-md border border-dashed border-border p-4">
          <h3 className="mb-1 text-sm font-semibold">Set a price</h3>
          <p className="mb-3 text-sm text-muted">Saving for a season that already has a price replaces it.</p>
          <AdminForm fields={fields} initial={rateDefaults(currencies.find((c) => c.code === "PKR")?.code ?? currencies[0]?.code)} action={setRateAction.bind(null, id, roomId)} submitLabel="Save price" successMessage="Price saved." />
        </div>
      </section>

      <section aria-labelledby="room-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="room-h" className="mb-4 text-lg font-semibold">Room details</h2>
        <AdminForm fields={ROOM_FIELDS} initial={roomInitial(room)} action={saveRoomAction.bind(null, id, roomId)} cancelHref={`/admin/hotels/${id}`} />
      </section>

      <section aria-labelledby="actions-h" className={`max-w-4xl space-y-3 ${card}`}>
        <h2 id="actions-h" className="text-lg font-semibold">Availability and removal</h2>
        <div className="flex flex-wrap gap-2">
          <ActionButton label={room.isAvailable ? "Mark unavailable" : "Mark available"} action={toggleRoomAction.bind(null, id, roomId, !room.isAvailable)} />
          <ActionButton variant="danger" label="Delete room type" confirm="Delete this room type and its prices?" action={deleteRoomAction.bind(null, id, roomId)} />
        </div>
      </section>
    </>
  );
}
