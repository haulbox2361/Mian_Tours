import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button, ButtonLink, EmptyState, Input, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { listAuditLogs, parseAuditFilters, type AuditFilters } from "@/server/admin/audit-admin";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Audit log" };

function href(f: Partial<AuditFilters>) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.entityType) p.set("entityType", f.entityType);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const qs = p.toString();
  return qs ? `/admin/audit?${qs}` : "/admin/audit";
}
const stamp = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19) + " UTC";

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseAuditFilters(await searchParams);
  const { rows, total, page, pageCount, entityTypes } = await listAuditLogs(await getAdminActor(), filters);
  return (
    <>
      <PageHeader title="Audit log" description="A permanent record of what was changed, by whom and when. It cannot be edited from the admin area." />
      <form method="get" action="/admin/audit" className="mb-6 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1.5fr_1fr_1fr_auto] lg:items-end">
        <label className="text-sm font-medium">Search<Input name="q" defaultValue={filters.q} placeholder="Action, summary, person or record id" className="mt-1" /></label>
        <label className="text-sm font-medium">Record type
          <Select name="entityType" defaultValue={filters.entityType} className="mt-1"><option value="">All types</option>{entityTypes.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}</Select>
        </label>
        <label className="text-sm font-medium">From<Input name="from" type="date" defaultValue={filters.from ?? ""} className="mt-1" /></label>
        <label className="text-sm font-medium">Until<Input name="to" type="date" defaultValue={filters.to ?? ""} className="mt-1" /></label>
        <div className="flex gap-2"><Button type="submit">Filter</Button><ButtonLink href="/admin/audit" variant="secondary">Clear</ButtonLink></div>
      </form>
      {rows.length === 0 ? <EmptyState title="No entries found" description="Try a different search or clear the filters." /> : (
        <>
          <p className="mb-2 text-sm text-muted">{total} entr{total === 1 ? "y" : "ies"}</p>
          <Table caption="Audit log">
            <THead><tr><TH>When</TH><TH>Who</TH><TH>What</TH><TH>Record</TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-xs text-muted">{stamp(r.createdAt)}{r.ip && <div>{r.ip}</div>}</TD>
                  <TD>{r.actorLabel ?? "—"}</TD>
                  <TD>
                    <div className="font-medium">{r.summary ?? r.action}</div><div className="text-xs text-muted">{r.action}</div>
                    {r.changes && Object.keys(r.changes).length > 0 && (
                      <details className="mt-1 text-xs"><summary className="cursor-pointer text-brand">Details</summary>
                        <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-surface-alt p-2">{JSON.stringify(r.changes, null, 2)}</pre>
                      </details>
                    )}
                  </TD>
                  <TD className="text-xs text-muted">{r.entityType.replace(/_/g, " ")}{r.entityId && <div className="break-all">{r.entityId}</div>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {pageCount > 1 && (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href({ ...filters, page: page - 1 })} className="text-brand hover:underline">← Newer</Link> : <span />}
              <span className="text-muted">Page {page} of {pageCount}</span>
              {page < pageCount ? <Link href={href({ ...filters, page: page + 1 })} className="text-brand hover:underline">Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
