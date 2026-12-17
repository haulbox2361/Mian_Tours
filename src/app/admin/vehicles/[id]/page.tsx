import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, rateLabel, titleCase } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listActiveCurrencies, listDestinationOptions, listSeasonOptions } from "@/server/admin/lookups";
import { getVehicleAdmin } from "@/server/admin/vehicles-admin";
import { deleteVehicleAction, deleteVehicleRateAction, saveVehicleAction, saveVehicleRateAction, toggleVehicleAction } from "../actions";
import { VEHICLE_FIELDS, vehicleDefaults, vehicleInitial, vehicleRateDefaults, vehicleRateFields, vehicleRateInitial } from "../fields";

export const metadata: Metadata = { title: "Vehicle" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function VehiclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const vehicle = isNew ? null : await getVehicleAdmin(actor, id);
  if (!isNew && !vehicle) notFound();

  if (!vehicle) {
    return (
      <>
        <PageHeader title="Add vehicle" description="Save the vehicle first, then add its rates." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={VEHICLE_FIELDS} initial={vehicleDefaults} action={saveVehicleAction.bind(null, null)} cancelHref="/admin/vehicles" submitLabel="Create vehicle" /></div>
      </>
    );
  }

  const [seasons, currencies, destinations] = await Promise.all([listSeasonOptions(), listActiveCurrencies(), listDestinationOptions()]);
  const fields = vehicleRateFields({
    seasons: seasons.map((s) => ({ value: s.id, label: `${s.name} (${formatDate(s.startDate)} – ${formatDate(s.endDate)})` })),
    currencies: currencies.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` })), destinations: destinations.map((d) => ({ value: d.id, label: d.name })),
  });
  const editId = (Array.isArray(sp.rate) ? sp.rate[0] : sp.rate) ?? "";
  const editing = vehicle.rates.find((r) => r.id === editId);

  return (
    <>
      <PageHeader title={vehicle.name} description={`${titleCase(vehicle.vehicleType)} · ${vehicle.passengerCapacity} passengers`}
        actions={<><Badge tone={vehicle.isActive ? "success" : "neutral"}>{vehicle.isActive ? "Active" : "Hidden"}</Badge>{vehicle.isActive && !vehicle.isAvailable && <Badge tone="warning">Unavailable</Badge>}</>} />
      <section aria-label="Visibility" className={`mb-8 flex flex-wrap items-center gap-2 ${card}`}>
        <ActionButton label={vehicle.isAvailable ? "Mark unavailable" : "Mark available"} action={toggleVehicleAction.bind(null, vehicle.id, "isAvailable", !vehicle.isAvailable)} />
        <ActionButton label={vehicle.isActive ? "Hide vehicle" : "Show vehicle"} action={toggleVehicleAction.bind(null, vehicle.id, "isActive", !vehicle.isActive)} />
      </section>

      <section id="rates" aria-labelledby="rates-h" className={`mb-8 max-w-4xl scroll-mt-6 ${card}`}>
        <h2 id="rates-h" className="mb-1 text-lg font-semibold">Rates</h2>
        <p className="mb-4 text-sm text-muted">A vehicle can have several rates, for example a per-day price and a different one for one route or season. A vehicle with no rate is quoted by staff.</p>
        {vehicle.rates.length > 0 && (
          <div className="mb-6">
            <Table caption="Vehicle rates">
              <THead><tr><TH>Rate</TH><TH>Applies to</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
              <TBody>
                {vehicle.rates.map((r) => (
                  <TR key={r.id}>
                    <TD className="font-medium">{rateLabel(r.pricingModel, r.priceMinor, r.currencyCode)}{r.notes && <div className="text-xs font-normal text-muted">{r.notes}</div>}</TD>
                    <TD className="text-muted">{[r.seasonName && `Season: ${r.seasonName}`, r.destinationName && `Destination: ${r.destinationName}`, r.routeLabel].filter(Boolean).join(" · ") || "Everywhere, all year"}</TD>
                    <TD className="space-x-2 whitespace-nowrap text-right">
                      <a href={`/admin/vehicles/${vehicle.id}?rate=${r.id}#rates`} className="text-sm text-brand hover:underline">Edit</a>
                      <ActionButton label="Remove" variant="ghost" confirm="Remove this rate?" action={deleteVehicleRateAction.bind(null, vehicle.id, r.id)} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="rounded-md border border-dashed border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">{editing ? "Edit rate" : "Add a rate"}</h3>
          <AdminForm key={editing?.id ?? "new"} fields={fields} initial={editing ? vehicleRateInitial(editing) : vehicleRateDefaults(currencies.find((c) => c.code === "PKR")?.code ?? currencies[0]?.code)}
            action={saveVehicleRateAction.bind(null, vehicle.id, editing?.id ?? null)} submitLabel={editing ? "Save rate" : "Add rate"} cancelHref={editing ? `/admin/vehicles/${vehicle.id}#rates` : undefined} resetOnSuccess={!editing} />
        </div>
      </section>

      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Details</h2>
        <AdminForm fields={VEHICLE_FIELDS} initial={vehicleInitial(vehicle)} action={saveVehicleAction.bind(null, vehicle.id)} cancelHref="/admin/vehicles" />
      </section>

      <section aria-labelledby="delete-h" className={`max-w-4xl ${card}`}>
        <h2 id="delete-h" className="mb-1 text-lg font-semibold">Delete</h2>
        <p className="mb-3 text-sm text-muted">Removes the vehicle from the website and trip planner. Saved inquiries and quotations keep their own copy.</p>
        <ActionButton variant="danger" label="Delete vehicle" confirm="Delete this vehicle and its rates?" action={deleteVehicleAction.bind(null, vehicle.id)} />
      </section>
    </>
  );
}
