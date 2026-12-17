import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { DestinationOrderEditor } from "@/components/admin/destination-order-editor";
import { ItineraryEditor } from "@/components/admin/itinerary-editor";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";
import { listActiveCurrencies, listDestinationOptions } from "@/server/admin/lookups";
import { getPackageAdmin } from "@/server/admin/packages-admin";
import { deletePackageAction, featurePackageAction, packageItineraryAction, publishPackageAction, savePackageAction, setPackageDestinationsAction } from "../actions";
import { packageDefaults, packageFields, packageInitial } from "../fields";

export const metadata: Metadata = { title: "Tour package" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function PackagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [pkg, currencies, destOptions] = await Promise.all([isNew ? null : getPackageAdmin(actor, id), listActiveCurrencies(), listDestinationOptions()]);
  if (!isNew && !pkg) notFound();
  const fields = packageFields({ slugLocked: pkg?.isPublished, currencies: currencies.map((c) => ({ value: c.code.trim(), label: `${c.code.trim()} · ${c.name}` })) });

  if (!pkg) {
    return (
      <>
        <PageHeader title="Add package" description="Save it first, then add destinations and the day-by-day itinerary." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={fields} initial={packageDefaults} action={savePackageAction.bind(null, null)} cancelHref="/admin/packages" submitLabel="Create package" /></div>
      </>
    );
  }
  return (
    <>
      <PageHeader title={pkg.title} description={`/${pkg.slug}`} actions={<><Badge tone={pkg.isPublished ? "success" : "neutral"}>{pkg.isPublished ? "Published" : "Hidden"}</Badge>{pkg.isFeatured && <Badge tone="brand">Featured</Badge>}</>} />
      <section aria-label="Visibility" className={`mb-8 flex flex-wrap items-center gap-2 ${card}`}>
        <ActionButton variant={pkg.isPublished ? "secondary" : "primary"} label={pkg.isPublished ? "Unpublish" : "Publish"} confirm={pkg.isPublished ? "Hide this package from the website?" : undefined} action={publishPackageAction.bind(null, pkg.id, !pkg.isPublished)} />
        <ActionButton label={pkg.isFeatured ? "Remove from featured" : "Feature on homepage"} action={featurePackageAction.bind(null, pkg.id, !pkg.isFeatured)} />
      </section>
      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Details</h2>
        <AdminForm fields={fields} initial={packageInitial(pkg)} action={savePackageAction.bind(null, pkg.id)} cancelHref="/admin/packages" />
      </section>
      <section aria-labelledby="dest-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="dest-h" className="mb-4 text-lg font-semibold">Destinations</h2>
        <DestinationOrderEditor current={pkg.destinations} options={destOptions} save={setPackageDestinationsAction.bind(null, pkg.id)} />
      </section>
      <section aria-labelledby="itin-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="itin-h" className="mb-4 text-lg font-semibold">Itinerary</h2>
        <ItineraryEditor initial={pkg.itinerary} maxDays={pkg.durationDays} save={packageItineraryAction.bind(null, pkg.id)} />
      </section>
      <section aria-labelledby="delete-h" className={`max-w-4xl ${card}`}>
        <h2 id="delete-h" className="mb-1 text-lg font-semibold">Delete</h2>
        <p className="mb-3 text-sm text-muted">Hides the package everywhere. Refused while upcoming tours are based on it.</p>
        <ActionButton variant="danger" label="Delete package" confirm="Delete this package?" action={deletePackageAction.bind(null, pkg.id)} />
      </section>
    </>
  );
}
