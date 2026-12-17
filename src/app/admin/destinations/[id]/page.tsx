import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { ImageListEditor } from "@/components/admin/image-list-editor";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui";
import { getDestinationAdmin } from "@/server/admin/destinations-admin";
import { getAdminActor } from "@/server/admin/guard";
import { listCityOptions, listCountryOptions, listRegionOptions } from "@/server/admin/lookups";
import {
  addDestinationImageAction, deleteActivityAction, deleteDestinationAction, featureDestinationAction, publishDestinationAction,
  removeDestinationImageAction, reorderDestinationImagesAction, saveActivityAction, saveDestinationAction, toggleActivityAction,
} from "../actions";
import { ACTIVITY_FIELDS, activityDefaults, destinationDefaults, destinationFields, destinationInitial } from "../fields";

export const metadata: Metadata = { title: "Destination" };
const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function DestinationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [dest, countries, regions, cities] = await Promise.all([isNew ? null : getDestinationAdmin(actor, id), listCountryOptions(), listRegionOptions(), listCityOptions()]);
  if (!isNew && !dest) notFound();
  const countryName = new Map(countries.map((c) => [c.id, c.name]));
  const fields = destinationFields({
    slugLocked: dest?.isPublished,
    countries: countries.map((c) => ({ value: c.id, label: c.name })),
    regions: regions.map((r) => ({ value: r.id, label: `${r.name} · ${countryName.get(r.countryId) ?? ""}` })),
    cities: cities.map((c) => ({ value: c.id, label: c.name })),
  });

  if (!dest) {
    const pk = countries.find((c) => c.name === "Pakistan")?.id;
    return (
      <>
        <PageHeader title="Add destination" description="Save it first, then add gallery photos and activities." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={fields} initial={destinationDefaults(pk)} action={saveDestinationAction.bind(null, null)} cancelHref="/admin/destinations" submitLabel="Create destination" /></div>
      </>
    );
  }

  const editId = (Array.isArray(sp.activity) ? sp.activity[0] : sp.activity) ?? "";
  const editing = dest.activities.find((a) => a.id === editId);

  return (
    <>
      <PageHeader title={dest.name} description={`/${dest.slug}`}
        actions={<><Badge tone={dest.isPublished ? "success" : "neutral"}>{dest.isPublished ? "Published" : "Hidden"}</Badge>{dest.isFeatured && <Badge tone="brand">Featured</Badge>}</>} />
      <section aria-label="Visibility" className={`mb-8 flex flex-wrap items-center gap-2 ${card}`}>
        <ActionButton variant={dest.isPublished ? "secondary" : "primary"} label={dest.isPublished ? "Unpublish" : "Publish"} confirm={dest.isPublished ? "Hide this destination from the website?" : undefined} action={publishDestinationAction.bind(null, dest.id, !dest.isPublished)} />
        <ActionButton label={dest.isFeatured ? "Remove from featured" : "Feature on homepage"} action={featureDestinationAction.bind(null, dest.id, !dest.isFeatured)} />
      </section>

      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Details</h2>
        <AdminForm fields={fields} initial={destinationInitial(dest)} action={saveDestinationAction.bind(null, dest.id)} cancelHref="/admin/destinations" />
      </section>

      <section aria-labelledby="gallery-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="gallery-h" className="mb-4 text-lg font-semibold">Gallery</h2>
        <ImageListEditor withCaption images={dest.images} add={addDestinationImageAction.bind(null, dest.id)} remove={removeDestinationImageAction.bind(null, dest.id)} reorder={reorderDestinationImagesAction.bind(null, dest.id)} />
      </section>

      <section id="activities" aria-labelledby="activities-h" className={`mb-8 max-w-4xl scroll-mt-6 ${card}`}>
        <h2 id="activities-h" className="mb-4 text-lg font-semibold">Activities</h2>
        {dest.activities.length === 0 ? <p className="mb-4 text-sm text-muted">No activities yet.</p> : (
          <ul className="mb-6 divide-y divide-border rounded-md border border-border">
            {dest.activities.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{a.name}{a.isAdventure && <Badge tone="info" className="ml-2">Adventure</Badge>}{!a.isActive && <Badge className="ml-2">Hidden</Badge>}</p>{a.description && <p className="truncate text-muted">{a.description}</p>}</div>
                <a href={`/admin/destinations/${dest.id}?activity=${a.id}#activities`} className="text-brand hover:underline">Edit</a>
                <ActionButton label={a.isActive ? "Hide" : "Show"} action={toggleActivityAction.bind(null, dest.id, a.id, !a.isActive)} />
                <ActionButton label="Delete" variant="ghost" confirm="Delete this activity?" action={deleteActivityAction.bind(null, dest.id, a.id)} />
              </li>
            ))}
          </ul>
        )}
        <div className="rounded-md border border-dashed border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">{editing ? `Edit “${editing.name}”` : "Add an activity"}</h3>
          <AdminForm key={editing?.id ?? "new"} fields={ACTIVITY_FIELDS}
            initial={editing ? { name: editing.name, description: editing.description ?? "", sortOrder: String(editing.sortOrder), isAdventure: editing.isAdventure, isActive: editing.isActive } : activityDefaults}
            action={saveActivityAction.bind(null, dest.id, editing?.id ?? null)} submitLabel={editing ? "Save activity" : "Add activity"} cancelHref={editing ? `/admin/destinations/${dest.id}#activities` : undefined} resetOnSuccess={!editing} />
        </div>
      </section>

      <section aria-labelledby="delete-h" className={`max-w-4xl ${card}`}>
        <h2 id="delete-h" className="mb-1 text-lg font-semibold">Delete</h2>
        <p className="mb-3 text-sm text-muted">Hides the destination everywhere. Refused while upcoming tours or published packages still use it.</p>
        <ActionButton variant="danger" label="Delete destination" confirm="Delete this destination?" action={deleteDestinationAction.bind(null, dest.id)} />
      </section>
    </>
  );
}
