import type { Metadata } from "next";
import Link from "next/link";
import { WriteOnly } from "@/components/admin/access";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, ButtonLink, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";
import { listCountries } from "@/server/admin/international-admin";

export const metadata: Metadata = { title: "Countries" };

export default async function CountriesPage() {
  const rows = await listCountries(await getAdminActor());
  return (
    <>
      <PageHeader title="Countries" description="Where your destinations can be." actions={<WriteOnly><ButtonLink href="/admin/settings/countries/new" size="sm">Add country</ButtonLink></WriteOnly>} />
      <Table caption="Countries">
        <THead><tr><TH>Name</TH><TH>Code</TH><TH>Type</TH><TH>Status</TH></tr></THead>
        <TBody>
          {rows.map((c) => (
            <TR key={c.id}>
              <TD><Link href={`/admin/settings/countries/${c.id}`} className="font-medium text-brand hover:underline">{c.name}</Link></TD>
              <TD>{c.isoCode}</TD>
              <TD>{c.isInternational ? "International" : "Home"}</TD>
              <TD><Badge tone={c.isEnabled ? "success" : "neutral"}>{c.isEnabled ? "Enabled" : "Disabled"}</Badge></TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
