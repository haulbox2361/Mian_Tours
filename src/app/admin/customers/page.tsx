import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button, ButtonLink, EmptyState, Input, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { listCustomers } from "@/server/admin/customers-admin";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const q = one("q").slice(0, 100);
  const { rows, total, page, pageCount } = await listCustomers(await getAdminActor(), { q, page: Number(one("page")) || 1 });
  const href = (p: number) => `/admin/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  return (
    <>
      <PageHeader title="Customers" description="Everyone who has sent a trip plan or a seat request. Customers are matched by phone number, so repeat visitors appear once." />
      <form method="get" action="/admin/customers" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="min-w-64 flex-1 text-sm font-medium">Search<Input name="q" defaultValue={q} placeholder="Name, phone or email" className="mt-1" /></label>
        <Button type="submit">Search</Button>{q && <ButtonLink href="/admin/customers" variant="secondary">Clear</ButtonLink>}
      </form>
      {rows.length === 0 ? <EmptyState title="No customers found" description={q ? "Try a different search." : "Customers appear here after their first inquiry or booking request."} /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} customer{total === 1 ? "" : "s"}</p>
          <Table caption="Customers">
            <THead><tr><TH>Name</TH><TH>Phone</TH><TH>Email</TH><TH>Custom inquiries</TH><TH>Group bookings</TH><TH>First seen</TH></tr></THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD><Link href={`/admin/customers/${c.id}`} className="font-medium text-brand hover:underline">{c.fullName}</Link></TD>
                  <TD>{c.phone}</TD><TD className="text-muted">{c.email ?? "—"}</TD>
                  <TD className="tabular-nums">{c.inquiries}</TD><TD className="tabular-nums">{c.bookings}</TD>
                  <TD className="text-muted">{formatDate(c.createdAt.toISOString().slice(0, 10))}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href(page - 1)} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href(page + 1)} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
