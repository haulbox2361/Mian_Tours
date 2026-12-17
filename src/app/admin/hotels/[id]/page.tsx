import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { ImageListEditor } from "@/components/admin/image-list-editor";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { getHotelAdmin } from "@/server/admin/hotels-admin";
import { listDestinationOptions } from "@/server/admin/lookups";
import { addHotelImageAction, createRoomAction, deleteHotelAction, removeHotelImageAction, reorderHotelImagesAction, saveHotelAction, toggleHotelAction } from "../actions";
import { ROOM_FIELDS, hotelDefaults, hotelFields, hotelInitial, roomDefaults } from "../fields";

export const metadata: Metadata = { title: "Hotel" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function HotelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [hotel, destinations] = await Promise.all([isNew ? null : getHotelAdmin(actor, id), listDestinationOptions()]);
  if (!isNew && !hotel) notFound();
  const fields = hotelFields({ destinations: destinations.map((d) => ({ value: d.id, label: d.name })) });

  if (!hotel) {
    return (
      <>
        <PageHeader title="Add hotel" description="Save the hotel first, then add room types, prices and photos." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={fields} initial={hotelDefaults()} action={saveHotelAction.bind(null, null)} cancelHref="/admin/hotels" submitLabel="Create hotel" /></div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={hotel.name} description={destinations.find((d) => d.id === hotel.destinationId)?.name} actions={<Badge tone={hotel.isActive ? "success" : "neutral"}>{hotel.isActive ? "Active" : "Hidden"}</Badge>} />
      <section aria-label="Visibility" className={`mb-8 flex flex-wrap items-center gap-2 ${card}`}>
        <ActionButton variant={hotel.isActive ? "secondary" : "primary"} label={hotel.isActive ? "Hide hotel" : "Show hotel"} action={toggleHotelAction.bind(null, hotel.id, !hotel.isActive)} />
      </section>

      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Details</h2>
        <AdminForm fields={fields} initial={hotelInitial(hotel)} action={saveHotelAction.bind(null, hotel.id)} cancelHref="/admin/hotels" />
      </section>

      <section aria-labelledby="rooms-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="rooms-h" className="mb-1 text-lg font-semibold">Room types and prices</h2>
        <p className="mb-4 text-sm text-muted">Open a room type to set its base nightly price and any seasonal prices.</p>
        {hotel.rooms.length === 0 ? <p className="mb-4 text-sm text-muted">No room types yet.</p> : (
          <div className="mb-6">
            <Table caption="Room types">
              <THead><tr><TH>Room type</TH><TH>Sleeps</TH><TH className="text-right">Base price / night</TH><TH>Seasonal</TH><TH>Status</TH></tr></THead>
              <TBody>
                {hotel.rooms.map((r) => (
                  <TR key={r.id}>
                    <TD><Link href={`/admin/hotels/${hotel.id}/rooms/${r.id}`} className="font-medium text-brand hover:underline">{r.name}</Link>{r.bedConfiguration && <div className="text-xs text-muted">{r.bedConfiguration}</div>}</TD>
                    <TD className="tabular-nums">{r.maxOccupancy}</TD>
                    <TD className="text-right tabular-nums">{r.baseRateMinor === null ? <span className="text-warning">Not set</span> : formatMoney(r.baseRateMinor, r.baseRateCurrency ?? "PKR")}</TD>
                    <TD className="tabular-nums">{r.seasonalRateCount}</TD>
                    <TD><Badge tone={r.isAvailable ? "success" : "neutral"}>{r.isAvailable ? "Available" : "Unavailable"}</Badge></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="rounded-md border border-dashed border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a room type</h3>
          <AdminForm fields={ROOM_FIELDS} initial={roomDefaults} action={createRoomAction.bind(null, hotel.id)} submitLabel="Add room type" />
        </div>
      </section>

      <section aria-labelledby="photos-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="photos-h" className="mb-4 text-lg font-semibold">Photos</h2>
        <ImageListEditor images={hotel.images} add={addHotelImageAction.bind(null, hotel.id)} remove={removeHotelImageAction.bind(null, hotel.id)} reorder={reorderHotelImagesAction.bind(null, hotel.id)} />
      </section>

      <section aria-labelledby="delete-h" className={`max-w-4xl ${card}`}>
        <h2 id="delete-h" className="mb-1 text-lg font-semibold">Delete</h2>
        <p className="mb-3 text-sm text-muted">Removes the hotel and its room types from the admin and the website. Saved inquiries and quotations keep their own copy of what was chosen.</p>
        <ActionButton variant="danger" label="Delete hotel" confirm="Delete this hotel and its room types?" action={deleteHotelAction.bind(null, hotel.id)} />
      </section>
    </>
  );
}
