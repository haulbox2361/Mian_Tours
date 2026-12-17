import { Badge, StatusBadge, TBody, TD, TH, THead, TR, Table } from "@/components/ui";
import { formatDate, formatDateRange, formatMoney, titleCase } from "@/lib/format";
import type { getInquiryDetail } from "@/server/admin/inquiry-admin";

type Detail = NonNullable<Awaited<ReturnType<typeof getInquiryDetail>>>;
const GROUPS = ["accommodation", "transport", "meals", "services"] as const;

export function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border bg-surface p-5 print:break-inside-avoid print:border-0 print:p-0 print:pb-4 ${className ?? ""}`}>
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>))}
    </dl>
  );
}

/** What the customer asked for. Shown on the inquiry page and on the print view, so both always agree. */
export function InquirySummary({ d }: { d: Detail }) {
  const { inquiry: i, customer: c } = d;
  const est = d.snapshot?.estimate ?? null;
  const cur = i.currencyCode;
  return (
    <div className="space-y-5">
      <Section title="Customer">
        <Dl rows={[["Name", c.fullName], ["Phone", c.phone], ["WhatsApp", c.whatsappNumber], ["Email", c.email]]} />
      </Section>
      <Section title="Trip">
        <Dl rows={[
          ["Departing from", i.departureCity], ["Dates", `${formatDateRange(i.departureDate, i.returnDate)} (${Math.max(1, Math.round((Date.parse(i.returnDate) - Date.parse(i.departureDate)) / 86_400_000))} nights)`],
          ["Travellers", `${i.adults} adult${i.adults === 1 ? "" : "s"}${i.children ? `, ${i.children} child${i.children === 1 ? "" : "ren"}` : ""}`],
          ["Route", d.places.map((p) => `${p.destinationNameSnapshot}${p.nights ? ` (${p.nights}n)` : ""}`).join(" → ")],
          ["Special requirements", i.specialRequirements ? <span className="whitespace-pre-wrap">{i.specialRequirements}</span> : null],
          ["Received", `${formatDate(i.createdAt.toISOString().slice(0, 10))} via ${i.source}`],
        ]} />
      </Section>
      <Section title="Selections">
        {d.selections.length === 0 ? <p className="text-sm text-muted">The customer did not choose any priced items.</p> : (
          <Table caption="Selections made by the customer">
            <THead><tr><TH>Item</TH><TH>Group</TH><TH className="text-right">Qty × units</TH><TH className="text-right">Total</TH></tr></THead>
            <TBody>
              {d.selections.map((s) => {
                const quote = (s.details as { needsQuote?: boolean }).needsQuote;
                const group = (s.details as { group?: string }).group ?? s.kind;
                return (
                  <TR key={s.id}>
                    <TD>{s.nameSnapshot}{(s.details as { detail?: string }).detail && <div className="text-xs text-muted">{(s.details as { detail?: string }).detail}</div>}</TD>
                    <TD><Badge tone="neutral">{titleCase(group)}</Badge></TD>
                    <TD className="text-right tabular-nums">{s.quantity} × {s.units}</TD>
                    <TD className="text-right tabular-nums">{quote || s.lineTotalMinor === null ? <Badge tone="warning">Quote needed</Badge> : formatMoney(s.lineTotalMinor, s.currencyCode)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>
      <Section title="Price estimate shown to the customer">
        {!est ? <p className="text-sm text-muted">No estimate was stored.</p> : (
          <div className="text-sm">
            <p className="mb-3 text-muted">An automatic estimate, not a quotation. Calculated by the pricing engine on the server when the inquiry was sent.</p>
            <dl className="space-y-1.5">
              {GROUPS.filter((g) => est.subtotals[g] > 0).map((g) => <Row key={g} label={`${titleCase(g)} subtotal`} value={formatMoney(est.subtotals[g], cur)} />)}
              {[...est.charges.map((l) => ({ l, sign: "" })), ...est.discounts.map((l) => ({ l, sign: "−" })), ...est.taxes.map((l) => ({ l, sign: "" }))].map(({ l, sign }) => <Row key={l.id + l.name} label={l.name} value={`${sign}${formatMoney(l.amountMinor, cur)}`} />)}
              <Row label="Estimated total" value={formatMoney(est.grandTotalMinor, cur)} strong />
              {est.perPersonMinor !== null && <Row label="Per person" value={formatMoney(est.perPersonMinor, cur)} />}
            </dl>
            {d.snapshot?.discountCode && <p className="mt-2 text-muted">Promo code entered: <code>{d.snapshot.discountCode}</code> ({est.codeStatus})</p>}
            {est.hasQuoteItems && <p className="mt-2 text-warning">Some items need a custom quote, so the real total will be higher.</p>}
          </div>
        )}
      </Section>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-4 ${strong ? "border-t border-border pt-2 font-semibold" : ""}`}><dt>{label}</dt><dd className="tabular-nums">{value}</dd></div>;
}

export { StatusBadge };
