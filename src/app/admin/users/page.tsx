import { WriteOnly } from "@/components/admin/access";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge, ButtonLink, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getAdminActor } from "@/server/admin/guard";
import { listUsers } from "@/server/admin/users-admin";

export const metadata: Metadata = { title: "Staff accounts" };

export default async function UsersPage() {
  const rows = await listUsers(await getAdminActor());
  return (
    <>
      <PageHeader title="Staff accounts" description="Who can sign in, and what they can do." actions={<WriteOnly><ButtonLink href="/admin/users/new" size="sm">Add account</ButtonLink></WriteOnly>} />
      <Table caption="Staff accounts">
        <THead><tr><TH>Name</TH><TH>Role</TH><TH>Status</TH><TH>Last sign-in</TH></tr></THead>
        <TBody>
          {rows.map((u) => (
            <TR key={u.id}>
              <TD><Link href={`/admin/users/${u.id}`} className="font-medium text-brand hover:underline">{u.fullName}</Link><div className="text-xs text-muted">{u.email}</div></TD>
              <TD>{u.roleName}</TD>
              <TD><Badge tone={!u.isActive ? "neutral" : u.awaitingPassword ? "warning" : "success"}>{!u.isActive ? "Deactivated" : u.awaitingPassword ? "No password yet" : "Active"}</Badge></TD>
              <TD className="text-muted">{u.lastLoginAt ? formatDate(u.lastLoginAt.toISOString().slice(0, 10)) : "Never"}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  );
}
