import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { ImageListEditor } from "@/components/admin/image-list-editor";
import { ItineraryEditor } from "@/components/admin/itinerary-editor";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, StatusBadge, statusMeta } from "@/components/ui";
import { formatDateRange } from "@/lib/format";
import { effectiveTourStatus } from "@/lib/tour-status";
import { getAdminActor } from "@/server/admin/guard";
import { listActiveCurrencies, listCityOptions, listDestinationOptions } from "@/server/admin/lookups";
import { MANUAL_TRANSITIONS, getTourAdmin, listPackageOptions } from "@/server/admin/tours";
import { getSiteSettings } from "@/server/public/settings";
import {
  addTourImageAction, deleteTourAction, duplicateTourAction, featureTourAction, publishTourAction, removeTourImageAction, reorderTourImagesAction,
  saveItineraryAction, saveTourAction, statusTourAction,
} from "../actions";
import { DUPLICATE_FIELDS, tourDefaults, tourFields, tourInitial } from "../fields";

export const metadata: Metadata = { title: "Tour" };
const MANUAL = ["draft", "booking_open", "departure_confirmed", "cancelled", "completed"] as const;
const CONFIRM: Record<string, string> = { cancelled: "Cancel this tour? It disappears from the website. Existing bookings stay on record.", completed: "Mark this tour as completed? It can no longer be edited." };

const card = "rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function TourPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [tour, destinations, cities, packages, currencies, settings] = await Promise.all([
    isNew ? null : getTourAdmin(actor, id), listDestinationOptions(), listCityOptions(true), listPackageOptions(actor), listActiveCurrencies(), getSiteSettings(),
  ]);
  if (!isNew && !tour) notFound();
  const fields = tourFields({
    isNew, slugLocked: tour?.isPublished,
    destinations: destinations.map((d) => ({ value: d.id, label: d.name })), cities: cities.map((c) => ({ value: c.id, label: c.name })),
    packages: packages.map((p) => ({ value: p.id, label: p.title })), currencies: currencies.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` })),
  });

  if (!tour) {
    return (
      <>
        <PageHeader title="Add tour" description="New tours start as drafts. Nothing shows on the website until you publish." />
        <div className={`max-w-4xl ${card}`}><AdminForm fields={fields} initial={tourDefaults} action={saveTourAction.bind(null, null)} cancelHref="/admin/tours" submitLabel="Create draft" /></div>
      </>
    );
  }

  const effective = effectiveTourStatus(tour.status, tour.totalSeats, tour.consumedSeats, settings.almostFullThresholdPercent);
  const locked = tour.status === "cancelled" || tour.status === "completed";
  const targets = MANUAL.filter((s) => MANUAL_TRANSITIONS[tour.status]?.includes(s) && !(s === "booking_open" && tour.status === "draft"));

  return (
    <>
      <PageHeader title={tour.title} description={`${formatDateRange(tour.departureDate, tour.returnDate)} · ${tour.durationDays} day${tour.durationDays === 1 ? "" : "s"}`}
        actions={tour.isPublished ? <Link href={`/tours/${tour.slug}`} className="text-sm font-medium text-brand hover:underline" target="_blank">View on website ↗</Link> : undefined} />

      <section aria-labelledby="status-h" className={`mb-8 space-y-4 ${card}`}>
        <h2 id="status-h" className="text-lg font-semibold">Status and visibility</h2>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge kind="tour" status={effective} />
          <Badge tone={tour.isPublished ? "success" : "neutral"}>{tour.isPublished ? "Published" : "Not published"}</Badge>
          {tour.isFeatured && <Badge tone="brand">Featured</Badge>}
          <span className="text-sm text-muted">{tour.consumedSeats} of {tour.totalSeats} seats confirmed · {tour.remainingSeats} left · {tour.openRequests} open request{tour.openRequests === 1 ? "" : "s"}</span>
          {tour.bookingCount > 0 && <Link href={`/admin/bookings?tourId=${tour.id}`} className="text-sm font-medium text-brand hover:underline">View bookings ({tour.bookingCount})</Link>}
        </div>
        {!locked ? (
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton variant={tour.isPublished ? "secondary" : "primary"} label={tour.isPublished ? "Unpublish" : "Publish"} confirm={tour.isPublished ? "Hide this tour from the website?" : undefined} action={publishTourAction.bind(null, tour.id, !tour.isPublished)} />
            <ActionButton label={tour.isFeatured ? "Remove from featured" : "Feature on homepage"} action={featureTourAction.bind(null, tour.id, !tour.isFeatured)} />
            {targets.map((s) => <ActionButton key={s} label={`Set to ${statusMeta("tour", s).label}`} variant={s === "cancelled" ? "ghost" : "secondary"} confirm={CONFIRM[s]} action={statusTourAction.bind(null, tour.id, s)} />)}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted">{tour.status === "cancelled" ? "This tour is cancelled and hidden." : "This tour is completed."}</p>
            {tour.status === "cancelled" && <ActionButton label="Reopen as draft" action={statusTourAction.bind(null, tour.id, "draft")} />}
          </div>
        )}
        <p className="text-sm text-muted">“Almost Full” and “Fully Booked” follow confirmed seats automatically and cannot be set by hand.</p>
      </section>

      <section aria-labelledby="details-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="details-h" className="mb-4 text-lg font-semibold">Tour details</h2>
        {locked ? <p className="text-sm text-muted">Cancelled or completed tours cannot be edited.</p> : (
          <AdminForm fields={fields} initial={tourInitial(tour)} action={saveTourAction.bind(null, tour.id)} cancelHref="/admin/tours" />
        )}
      </section>

      <section aria-labelledby="itinerary-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="itinerary-h" className="mb-1 text-lg font-semibold">Itinerary</h2>
        <p className="mb-4 text-sm text-muted">One entry per day, up to {tour.durationDays}. Saving replaces the whole itinerary.</p>
        {locked ? <p className="text-sm text-muted">Locked.</p> : <ItineraryEditor initial={tour.itinerary} maxDays={tour.durationDays} save={saveItineraryAction.bind(null, tour.id)} />}
      </section>

      <section aria-labelledby="photos-h" className={`mb-8 max-w-4xl ${card}`}>
        <h2 id="photos-h" className="mb-4 text-lg font-semibold">Photos</h2>
        <ImageListEditor images={tour.images} add={addTourImageAction.bind(null, tour.id)} remove={removeTourImageAction.bind(null, tour.id)} reorder={reorderTourImagesAction.bind(null, tour.id)} />
      </section>

      <section aria-labelledby="more-h" className={`mb-8 max-w-4xl space-y-6 ${card}`}>
        <h2 id="more-h" className="text-lg font-semibold">Copy or delete</h2>
        <div>
          <h3 className="mb-1 text-sm font-semibold">Copy to a new date</h3>
          <p className="mb-3 text-sm text-muted">Copies the details, itinerary and photos as a hidden draft. Bookings are never copied.</p>
          <AdminForm fields={DUPLICATE_FIELDS} action={duplicateTourAction.bind(null, tour.id)} submitLabel="Copy tour" successMessage="Copied." />
        </div>
        <div className="border-t border-border pt-4">
          <h3 className="mb-1 text-sm font-semibold">Delete</h3>
          <p className="mb-3 text-sm text-muted">{tour.bookingCount > 0 ? "This tour has bookings, so it cannot be deleted. Cancel it instead to keep the history." : "Removes the tour from the admin and the website."}</p>
          <ActionButton variant="danger" label="Delete tour" confirm="Delete this tour?" action={deleteTourAction.bind(null, tour.id)} />
        </div>
      </section>
    </>
  );
}
