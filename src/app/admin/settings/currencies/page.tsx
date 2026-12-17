import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listCurrencies } from "@/server/admin/money-places-admin";
import { addCurrencyAction, addRateAction, setCurrencyActiveAction } from "./actions";
import { currencyFields, rateFields } from "./fields";

export const metadata: Metadata = { title: "Currencies" };
const card = "mt-8 max-w-3xl rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function CurrenciesPage() {
  const { home, currencies } = await listCurrencies(await getAdminActor());
  const foreign = currencies.filter((c) => c.code !== home);
  return (
    <>
      <PageHeader title="Currencies" description={`Home currency: ${home}. Exchange rates only show visitors a guide price; nothing is ever charged at them.`} />
      <Table caption="Currencies">
        <THead><tr><TH>Currency</TH><TH>Latest rate</TH><TH>Status</TH></tr></THead>
        <TBody>
          {currencies.map((c) => (
            <TR key={c.code}>
              <TD className="font-medium">{c.code} · {c.name}</TD>
              <TD>{c.code === home ? "Home" : c.rate ? `${Number(c.rate.rate)} ${home}, ${formatDate(c.rate.effectiveAt.toISOString().slice(0, 10))}` : "None yet"}</TD>
              <TD>{c.code === home ? "On" : <ActionButton label={c.isActive ? "Switch off" : "Switch on"} action={setCurrencyActiveAction.bind(null, c.code, !c.isActive)} />}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <section aria-label="Add currency" className={card}><h2 className="mb-4 text-lg font-semibold">Add a currency</h2><AdminForm fields={currencyFields} initial={{ code: "", name: "", symbol: "" }} action={addCurrencyAction} submitLabel="Add currency" /></section>
      {foreign.length > 0 && (
        <section aria-label="Exchange rate" className={card}><h2 className="mb-4 text-lg font-semibold">Set an exchange rate</h2><AdminForm key={foreign.length} fields={rateFields(foreign.map((c) => ({ value: c.code, label: c.code })))} initial={{ currency: foreign[0].code, rate: "" }} action={addRateAction} submitLabel="Save rate" /></section>
      )}
    </>
  );
}
