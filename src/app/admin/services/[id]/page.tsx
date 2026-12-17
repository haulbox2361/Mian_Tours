import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatMoney, titleCase } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listActiveCurrencies, listDestinationOptions, listSeasonOptions } from "@/server/admin/lookups";
import { getServiceAdmin } from "@/server/admin/services-admin";
import { deleteServiceAction, deleteServiceRateAction, saveServiceAction, setServiceRateAction, toggleServiceAction } from "../actions";
import { serviceDefaults, serviceFields, serviceInitial, serviceRateDefaults, serviceRateFields } from "../fields";

export const metadata: Metadata = { title: "Service" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [svc, destinations] = await Promise.all([isNew ? null : getServiceAdmin(actor, id), listDestinationOptions()]);
  if (!isNew && !svc) notFound();
  const fields = serviceFields({ destinations: destinations.map((d) => ({ value: d.id, label: d.name })) });

  if (!svc) {
    return (
      <>
        <PageHeader title="Add service" description="Save the service first, then set its price." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={fields} initial={serviceDefaults} action={saveServiceAction.bind(null, null)} cancelHref="/admin/services" submitLabel="Create service" /></div>
      </>
    );
  }

  const [seasons, currencies] = await Promise.all([listSeasonOptions(), listActiveCurrencies()]);
  const rateFields = serviceRateFields({ seasons: seasons.map((s) => ({ value: s.id, label: `${s.name} (${formatDate(s.startDate)} – ${formatDate(s.endDate)})` })), currencies: currencies.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` })) });
  const hasBase = svc.rates.some((r) => r.seasonId === null);

  return (
    <>
      <PageHeader title={svc.name} description={`${titleCase(svc.category)} · charged ${titleCase(svc.pricingUnit).toLowerCase()}`} actions={<Badge tone={svc.isActive ? "success" : "neutral"}>{svc.isActive ? "Active" : "Hidden"}</Badge>} />
      <section aria-label="Visibility" className={`mb-8 flex flex-wrap items-center gap-2 ${card}`}>
        <ActionButton label={svc.isActive ? "Hide service" : "Show service"} action={toggleServiceAction.bind(null, svc.id, !svc.isActive)} />
      </section>

      <section aria-labelledby="rates-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="rates-h" className="mb-1 text-lg font-semibold">Prices</h2>
        <p className="mb-4 text-sm text-muted">The base price applies all year. A seasonal price replaces it during that season.</p>
        {!hasBase && <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">No base price yet.</p>}
        {svc.rates.length > 0 && (
          <div className="mb-6">
            <Table caption="Service prices">
              <THead><tr><TH>Applies to</TH><TH className="text-right">Price</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
              <TBody>
                {svc.rates.map((r) => (
                  <TR key={r.id}>
                    <TD>{r.seasonId === null ? <span className="font-medium">Base price</span> : r.seasonName}</TD>
                    <TD className="text-right tabular-nums">{formatMoney(r.priceMinor, r.currencyCode)}</TD>
                    <TD className="text-right"><ActionButton label="Remove" variant="ghost" confirm="Remove this price?" action={deleteServiceRateAction.bind(null, svc.id, r.id)} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="rounded-md border border-dashed border-border p-4">
          <h3 className="mb-1 text-sm font-semibold">Set a price</h3>
          <p className="mb-3 text-sm text-muted">Saving for a season that already has a price replaces it.</p>
          <AdminForm fields={rateFields} initial={serviceRateDefaults(currencies.find((c) => c.code === "PKR")?.code ?? currencies[0]?.code)} action={setServiceRateAction.bind(null, svc.id)} submitLabel="Save price" />
        </div>
      </section>

      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Details</h2>
        <AdminForm fields={fields} initial={serviceInitial(svc)} action={saveServiceAction.bind(null, svc.id)} cancelHref="/admin/services" />
      </section>

      <section aria-labelledby="delete-h" className={`max-w-4xl ${card}`}>
        <h2 id="delete-h" className="mb-1 text-lg font-semibold">Delete</h2>
        <p className="mb-3 text-sm text-muted">Removes the service from the website and trip planner. Saved inquiries and quotations keep their own copy.</p>
        <ActionButton variant="danger" label="Delete service" confirm="Delete this service and its prices?" action={deleteServiceAction.bind(null, svc.id)} />
      </section>
    </>
  );
}
