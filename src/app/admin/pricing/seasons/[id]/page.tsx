import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { PageHeader } from "@/components/admin/page-header";
import { getAdminActor } from "@/server/admin/guard";
import { getSeason } from "@/server/admin/pricing-rules";
import { saveSeasonAction } from "../../actions";
import { SEASON_FIELDS } from "../../fields";

export const metadata: Metadata = { title: "Season" };

export default async function SeasonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const season = isNew ? null : await getSeason(actor, id);
  if (!isNew && !season) notFound();
  return (
    <>
      <PageHeader title={isNew ? "Add season" : season!.name} description="Seasonal rates for hotels, vehicles and services, and seasonal pricing rules, follow these dates." />
      <div className="max-w-2xl rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm fields={SEASON_FIELDS} initial={season ? { name: season.name, startDate: season.startDate, endDate: season.endDate, priority: String(season.priority), isActive: season.isActive } : { priority: "0", isActive: true }}
          action={saveSeasonAction.bind(null, isNew ? null : id)} cancelHref="/admin/pricing" />
      </div>
    </>
  );
}
