import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/server/admin/actor";
import { getAdminActor } from "@/server/admin/guard";
import { getCountry } from "@/server/admin/international-admin";
import { listPlaces } from "@/server/admin/money-places-admin";
import { addCityAction, addRegionAction, saveCountryAction, setDepartureCityAction } from "../actions";
import { countryFields } from "../fields";
import { cityFields, regionFields } from "../places";

export const metadata: Metadata = { title: "Country" };
const card = "max-w-2xl rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function CountryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  if (isNew) requirePermission(actor, "settings:write");
  const country = isNew ? null : await getCountry(actor, id);
  const places = country ? await listPlaces(actor, country.id) : null;
  if (!isNew && !country) notFound();
  return (
    <>
      <PageHeader title={country?.name ?? "Add country"} />
      <div className={card}>
        <AdminForm key={country ? `${country.name}|${country.isoCode}|${country.isEnabled}` : "new"} fields={countryFields} initial={{ name: country?.name ?? "", isoCode: country?.isoCode ?? "", isEnabled: country?.isEnabled ?? true }} action={saveCountryAction.bind(null, country?.id ?? null)} cancelHref="/admin/settings/countries" />
      </div>
      {country && places && (
        <>
          <section aria-label="Regions and cities" className={`mt-8 ${card}`}>
            <h2 className="mb-4 text-lg font-semibold">Regions and cities</h2>
            {places.regions.length === 0 && <p className="text-sm text-muted">No regions yet. Add a region first, then its cities.</p>}
            {places.regions.map((r) => (
              <div key={r.id} className="mb-4">
                <h3 className="font-medium">{r.name}</h3>
                <ul className="mt-1 space-y-2">
                  {places.cities.filter((c) => c.regionId === r.id).map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{c.name}{c.isDepartureCity ? " · departure city" : ""}</span>
                      <ActionButton label={c.isDepartureCity ? "Remove as departure" : "Use for departures"} action={setDepartureCityAction.bind(null, c.id, !c.isDepartureCity)} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
          <section aria-label="Add region" className={`mt-8 ${card}`}><h2 className="mb-4 text-lg font-semibold">Add a region</h2><AdminForm key={places.regions.length} fields={regionFields} initial={{ name: "" }} action={addRegionAction.bind(null, country.id)} submitLabel="Add region" /></section>
          {places.regions.length > 0 && (
            <section aria-label="Add city" className={`mt-8 ${card}`}><h2 className="mb-4 text-lg font-semibold">Add a city</h2><AdminForm key={`${places.regions.length}-${places.cities.length}`} fields={cityFields(places.regions.map((r) => ({ value: r.id, label: r.name })))} initial={{ name: "", regionId: places.regions[0].id, isDepartureCity: false }} action={addCityAction.bind(null, country.id)} submitLabel="Add city" /></section>
          )}
        </>
      )}
    </>
  );
}
