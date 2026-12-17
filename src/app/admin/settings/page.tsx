import type { Metadata } from "next";
import Link from "next/link";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import type { FormValues } from "@/lib/admin-form";
import { getAdminActor } from "@/server/admin/guard";
import { getInternationalEnabled } from "@/server/admin/international-admin";
import { getCompanySettings } from "@/server/admin/settings-admin";
import { saveSettingsAction, setInternationalAction } from "./actions";
import { settingsFields } from "./fields";

export const metadata: Metadata = { title: "Company settings" };

export default async function SettingsPage() {
  const actor = await getAdminActor();
  const [row, international] = await Promise.all([getCompanySettings(actor), getInternationalEnabled(actor)]);
  const values = (row ?? { companyName: "Mian Tours & Travels", almostFullThresholdPercent: 85, emailNotificationsEnabled: false, customerEmailConfirmations: true }) as Record<string, unknown>;
  const initial: FormValues = Object.fromEntries(settingsFields.map((f) => [f.name, f.type === "checkbox" ? values[f.name] === true : values[f.name] == null ? "" : String(values[f.name])]));
  return (
    <>
      <PageHeader title="Company settings" description="Shown across the website and on quotations. Only a Super Admin can change them." />
      <section aria-labelledby="intl-h" className="mb-8 max-w-3xl rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h2 id="intl-h" className="mb-1 text-lg font-semibold">International travel: {international ? "On" : "Off"}</h2>
        <p className="mb-4 text-sm text-muted">{international ? "Destinations, tours and packages in enabled countries are on the website." : "Everything outside Pakistan is hidden from the website and cannot be booked."}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton label={international ? "Switch off" : "Switch on"} confirm={international ? "Hide all international content?" : "Show international content?"} action={setInternationalAction.bind(null, !international)} />
          <Link href="/admin/settings/countries" className="text-sm font-medium text-brand hover:underline">Manage countries</Link>
          <Link href="/admin/settings/currencies" className="text-sm font-medium text-brand hover:underline">Currencies and exchange rates</Link>
        </div>
      </section>
      <div className="max-w-3xl rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm key={String((row?.updatedAt as Date | undefined)?.getTime() ?? 0)} fields={settingsFields} initial={initial} action={saveSettingsAction} successMessage="Settings saved." />
      </div>
    </>
  );
}
