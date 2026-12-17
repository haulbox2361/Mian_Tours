import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { PageHeader } from "@/components/admin/page-header";
import { getAdminActor } from "@/server/admin/guard";
import { listActiveCurrencies } from "@/server/admin/lookups";
import { getAdjustment, listSeasons } from "@/server/admin/pricing-rules";
import { saveRuleAction } from "../../actions";
import { ruleDefaults, ruleFields, ruleInitial } from "../../fields";

export const metadata: Metadata = { title: "Pricing rule" };

export default async function RulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  const isNew = id === "new";
  const [rule, seasons, currencies] = await Promise.all([isNew ? null : getAdjustment(actor, id), listSeasons(actor), listActiveCurrencies()]);
  if (!isNew && !rule) notFound();
  const fields = ruleFields({ currencies: currencies.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` })), seasons: seasons.map((s) => ({ value: s.id, label: s.name })) });
  return (
    <>
      <PageHeader title={isNew ? "Add pricing rule" : rule!.name} description="The pricing engine applies active rules to every estimate on the server, so customers cannot change them." />
      <div className="max-w-3xl rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm fields={fields} initial={rule ? ruleInitial(rule) : ruleDefaults} action={saveRuleAction.bind(null, isNew ? null : id)} cancelHref="/admin/pricing" />
      </div>
    </>
  );
}
