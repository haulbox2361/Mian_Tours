import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, ButtonLink, EmptyState, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatMoney, titleCase } from "@/lib/format";
import { formatPercentBp } from "@/lib/pricing";
import { getAdminActor } from "@/server/admin/guard";
import { listAdjustments, listSeasons } from "@/server/admin/pricing-rules";
import { deleteRuleAction, deleteSeasonAction, toggleRuleAction, toggleSeasonAction } from "./actions";

export const metadata: Metadata = { title: "Pricing rules" };
const KIND_TONE = { fee: "info", surcharge: "warning", discount: "success", tax: "neutral" } as const;

export default async function PricingPage() {
  const actor = await getAdminActor();
  const [rules, seasons] = await Promise.all([listAdjustments(actor), listSeasons(actor)]);
  return (
    <>
      <PageHeader title="Pricing rules" description="Fees, seasonal surcharges, taxes, discounts and promo codes applied by the pricing engine to every estimate and quotation. Nothing here is hardcoded in the website."
        actions={<WriteOnly><ButtonLink href="/admin/pricing/rules/new" size="sm">Add pricing rule</ButtonLink></WriteOnly>} />
      {rules.length === 0 ? <EmptyState title="No pricing rules yet" description="Estimates show only the priced items until you add a fee, tax or discount." /> : (
        <Table caption="Pricing rules">
          <THead><tr><TH>Name</TH><TH>Type</TH><TH>Value</TH><TH>Scope</TH><TH>Promo code</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {rules.map((r) => (
              <TR key={r.id}>
                <TD className="font-medium"><Link href={`/admin/pricing/rules/${r.id}`} className="hover:underline">{r.name}</Link></TD>
                <TD><Badge tone={KIND_TONE[r.kind as keyof typeof KIND_TONE]}>{titleCase(r.kind)}</Badge></TD>
                <TD>{r.calc === "percent" ? formatPercentBp(r.percentBp ?? 0) : `${formatMoney(r.amountMinor ?? 0, r.currencyCode ?? "PKR")} ${r.per === "person" ? "per traveller" : "per trip"}`}</TD>
                <TD className="text-muted">{[r.seasonName && `Season: ${r.seasonName}`, r.validFrom && `from ${formatDate(r.validFrom)}`, r.validTo && `until ${formatDate(r.validTo)}`].filter(Boolean).join(" · ") || "Always"}</TD>
                <TD>{r.code ? <code className="rounded bg-surface-alt px-1.5 py-0.5 text-xs">{r.code}</code> : <span className="text-muted">{r.kind === "discount" ? "Automatic" : "—"}</span>}</TD>
                <TD><Badge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? "Active" : "Disabled"}</Badge></TD>
                <TD className="space-x-2 whitespace-nowrap text-right">
                  <ActionButton label={r.isActive ? "Disable" : "Enable"} action={toggleRuleAction.bind(null, r.id, !r.isActive)} />
                  <ActionButton label="Delete" variant="ghost" confirm="Delete this rule? Saved estimates keep their own prices." action={deleteRuleAction.bind(null, r.id)} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <div className="mb-6 mt-12 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Seasons</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Date ranges used for seasonal room, vehicle and service rates and for seasonal pricing rules.</p>
        </div>
        <WriteOnly><ButtonLink href="/admin/pricing/seasons/new" size="sm" variant="secondary">Add season</ButtonLink></WriteOnly>
      </div>
      {seasons.length === 0 ? <EmptyState title="No seasons yet" description="Add a season such as Summer peak to give hotels, vehicles and rules different prices by date." /> : (
        <Table caption="Seasons">
          <THead><tr><TH>Season</TH><TH>Dates</TH><TH>Priority</TH><TH>Used by</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
          <TBody>
            {seasons.map((s) => (
              <TR key={s.id}>
                <TD className="font-medium"><Link href={`/admin/pricing/seasons/${s.id}`} className="hover:underline">{s.name}</Link></TD>
                <TD>{formatDate(s.startDate)} – {formatDate(s.endDate)}</TD>
                <TD>{s.priority}</TD>
                <TD className="text-muted">{s.rateCount} rate{s.rateCount === 1 ? "" : "s"}, {s.ruleCount} rule{s.ruleCount === 1 ? "" : "s"}</TD>
                <TD><Badge tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Active" : "Disabled"}</Badge></TD>
                <TD className="space-x-2 whitespace-nowrap text-right">
                  <ActionButton label={s.isActive ? "Disable" : "Enable"} action={toggleSeasonAction.bind(null, s.id, !s.isActive)} />
                  <ActionButton label="Delete" variant="ghost" confirm="Delete this season?" action={deleteSeasonAction.bind(null, s.id)} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
