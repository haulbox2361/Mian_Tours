"use client";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { deleteDraftQuotationAction, saveQuotationAction, sendQuotationAction } from "@/app/admin/quotations/actions";
import { ActionButton } from "@/components/admin/confirm-button";
import { Button, ButtonLink, Input, Select, Textarea } from "@/components/ui";
import { bpToInput, minorToInput, parseMoneyToMinor, parsePercentToBp } from "@/lib/admin-form";
import { formatMoney } from "@/lib/format";
import {
  QUOTE_CATEGORIES, QUOTE_CATEGORY_LABEL, computeQuotation, isAdjustmentCategory, quotationSendProblems,
  type QuoteCategory, type QuoteLineInput, type QuoteTotals,
} from "@/lib/quotation";

export type EditorLine = { category: QuoteCategory; description: string; quantity: number; unitPriceMinor: number; percentBp: number | null };
export type EditorInitial = { lines: EditorLine[]; notes: string; validUntil: string };

export type Row = { key: number; category: QuoteCategory; mode: "amount" | "percent"; description: string; quantity: string; price: string; percent: string };
type RowErrors = Partial<Record<"description" | "quantity" | "price" | "percent", string>>;

const toRow = (l: EditorLine, key: number): Row => ({
  key, category: l.category, mode: l.percentBp !== null ? "percent" : "amount", description: l.description,
  quantity: String(l.quantity), price: l.unitPriceMinor ? minorToInput(l.unitPriceMinor) : "", percent: bpToInput(l.percentBp),
});

/** Turns what was typed into lines the calculator and the server understand. Money and percentages never pass through floats. */
export function parseRows(rows: readonly Row[]): { lines: QuoteLineInput[]; errors: Record<number, RowErrors> } {
  const errors: Record<number, RowErrors> = {};
  const lines: QuoteLineInput[] = [];
  for (const r of rows) {
    const e: RowErrors = {};
    const description = r.description.trim();
    if (description.length < 2) e.description = "Describe the item";
    else if (description.length > 200) e.description = "Keep it under 200 characters";
    let quantity = 1, unitPriceMinor = 0, percentBp: number | null = null;
    if (r.mode === "percent" && isAdjustmentCategory(r.category)) {
      percentBp = parsePercentToBp(r.percent);
      if (percentBp === null || percentBp < 1 || percentBp > 10_000) { e.percent = "Enter 0.01 to 100"; percentBp = null; }
    } else {
      if (!/^\d+$/.test(r.quantity.trim()) || Number(r.quantity) < 1 || Number(r.quantity) > 100_000) e.quantity = "Whole number, 1 or more";
      else quantity = Number(r.quantity);
      const p = r.price.trim() === "" ? 0 : parseMoneyToMinor(r.price);
      if (p === null || p > 100_000_000_000) e.price = "Enter an amount such as 1500 or 1500.50";
      else unitPriceMinor = p;
    }
    if (Object.keys(e).length) errors[r.key] = e;
    lines.push({ category: r.category, description, quantity, unitPriceMinor, percentBp });
  }
  return { lines, errors };
}

const money = (n: number, cur: string) => formatMoney(n, cur);

export function QuotationEditor({ id, currency, initial, shareUrl, pdfHref }: {
  id: string; currency: string; initial: EditorInitial; shareUrl: string | null; pdfHref: string;
}) {
  const router = useRouter();
  const nextKey = useRef(initial.lines.length);
  const [rows, setRows] = useState<Row[]>(() => initial.lines.map(toRow));
  const [notes, setNotes] = useState(initial.notes);
  const [validUntil, setValidUntil] = useState(initial.validUntil);
  const [pending, startTransition] = useTransition();
  const [serverErrors, setServerErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const { lines, errors } = useMemo(() => parseRows(rows), [rows]);
  const hasErrors = Object.keys(errors).length > 0;
  const payload = useMemo(() => ({ lines, notes: notes.trim() || null, validUntil: validUntil || null }), [lines, notes, validUntil]);
  const [saved, setSaved] = useState(() => JSON.stringify({ lines: initial.lines.map((l) => ({ ...l, description: l.description.trim() })), notes: initial.notes.trim() || null, validUntil: initial.validUntil || null }));
  const dirty = JSON.stringify(payload) !== saved;

  const preview = useMemo((): { totals: QuoteTotals | null; tooLarge: boolean } => {
    if (hasErrors) return { totals: null, tooLarge: false };
    try { return { totals: computeQuotation(lines, currency), tooLarge: false }; } catch { return { totals: null, tooLarge: true }; }
  }, [lines, currency, hasErrors]);
  const problems = preview.totals ? quotationSendProblems(preview.totals, validUntil || null, new Date().toISOString().slice(0, 10)) : [];

  const add = (category: QuoteCategory) => {
    const key = nextKey.current++;
    setRows((r) => [...r, { key, category, mode: "amount", description: "", quantity: "1", price: "", percent: "" }]);
  };
  const patch = (key: number, p: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)));

  function save() {
    setMessage(null); setServerErrors({});
    if (hasErrors) { setMessage({ tone: "error", text: "Please fix the highlighted fields first." }); return; }
    startTransition(async () => {
      const res = await saveQuotationAction(id, payload);
      if (res.ok) { setSaved(JSON.stringify(payload)); setMessage({ tone: "ok", text: "Saved. Totals were recalculated by the server." }); router.refresh(); }
      else { setServerErrors(res.fieldErrors ?? {}); setMessage({ tone: "error", text: res.error }); }
    });
  }

  const rowError = (index: number, key: number, field: keyof RowErrors) => errors[key]?.[field] ?? serverErrors[`lines.${index}.${field === "price" ? "unitPriceMinor" : field === "percent" ? "percentBp" : field}`]?.[0];
  const blocked = (e: React.MouseEvent) => { if (dirty) e.preventDefault(); };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        {rows.length === 0 && <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">No lines yet. Add the priced items first, then any extra charges, discounts or taxes.</p>}
        {rows.map((r, index) => {
          const adjustable = isAdjustmentCategory(r.category);
          const computed = preview.totals?.lines[index];
          const n = index + 1;
          const err = (f: keyof RowErrors) => rowError(index, r.key, f);
          return (
            <div key={r.key} className="grid gap-2 rounded-lg border border-border bg-surface p-3 md:grid-cols-[10.5rem_1fr_6rem_9rem_9rem_auto] md:items-start">
              <div>
                <Select aria-label={`Category, line ${n}`} value={r.category} onChange={(e) => { const category = e.target.value as QuoteCategory; patch(r.key, { category, mode: isAdjustmentCategory(category) ? r.mode : "amount" }); }}>
                  {QUOTE_CATEGORIES.map((c) => <option key={c} value={c}>{QUOTE_CATEGORY_LABEL[c]}</option>)}
                </Select>
              </div>
              <div>
                <Input aria-label={`Description, line ${n}`} aria-invalid={err("description") ? true : undefined} value={r.description} maxLength={200} placeholder="What is being charged" onChange={(e) => patch(r.key, { description: e.target.value })} />
                {err("description") && <p role="alert" className="mt-1 text-xs text-danger">{err("description")}</p>}
              </div>
              {r.mode === "percent" ? (
                <>
                  <div className="md:col-span-2">
                    <div className="relative"><Input aria-label={`Percentage, line ${n}`} aria-invalid={err("percent") ? true : undefined} inputMode="decimal" value={r.percent} placeholder="e.g. 16" onChange={(e) => patch(r.key, { percent: e.target.value })} className="pr-8" /><span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">%</span></div>
                    {err("percent") && <p role="alert" className="mt-1 text-xs text-danger">{err("percent")}</p>}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <Input aria-label={`Quantity, line ${n}`} aria-invalid={err("quantity") ? true : undefined} inputMode="numeric" value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} />
                    {err("quantity") && <p role="alert" className="mt-1 text-xs text-danger">{err("quantity")}</p>}
                  </div>
                  <div>
                    <Input aria-label={`Unit price, line ${n}`} aria-invalid={err("price") ? true : undefined} inputMode="decimal" value={r.price} placeholder="0" onChange={(e) => patch(r.key, { price: e.target.value })} />
                    {err("price") && <p role="alert" className="mt-1 text-xs text-danger">{err("price")}</p>}
                  </div>
                </>
              )}
              <div className="flex items-center justify-between gap-2 md:justify-end">
                <span className="min-w-24 text-right text-sm font-medium tabular-nums" aria-label={`Line total, line ${n}`}>{computed ? `${r.category === "discount" ? "−" : ""}${money(computed.totalMinor, currency)}` : "—"}</span>
                <button type="button" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))} aria-label={`Remove line ${n}`} className="rounded-md px-2 py-1 text-sm text-danger hover:bg-danger-soft">Remove</button>
              </div>
              {adjustable && (
                <label className="flex items-center gap-2 text-xs text-muted md:col-span-6">
                  <input type="checkbox" className="size-4 accent-brand" checked={r.mode === "percent"} onChange={(e) => patch(r.key, { mode: e.target.checked ? "percent" : "amount" })} aria-label={`Calculate line ${n} as a percentage`} />
                  Calculate as a percentage {r.category === "tax" ? "of the amount after discounts" : "of the priced items"}
                </label>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => add("accommodation")}>Add item</Button>
          <Button size="sm" variant="secondary" onClick={() => add("fee")}>Add charge</Button>
          <Button size="sm" variant="secondary" onClick={() => add("discount")}>Add discount</Button>
          <Button size="sm" variant="secondary" onClick={() => add("tax")}>Add tax</Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <label className="block text-sm font-medium">Valid until
            <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="mt-1 max-w-xs" aria-invalid={serverErrors.validUntil ? true : undefined} />
            <span className="mt-1 block text-sm font-normal text-muted">Required before sending. Nothing is assumed: choose the date that suits this customer.</span>
            {serverErrors.validUntil && <span role="alert" className="block text-sm text-danger">{serverErrors.validUntil[0]}</span>}
          </label>
          <label className="block text-sm font-medium">Notes for the customer
            <Textarea value={notes} maxLength={2000} rows={4} onChange={(e) => setNotes(e.target.value)} className="mt-1" placeholder="Shown on the PDF. For example payment terms or what is not included." />
          </label>
        </div>

        <aside aria-label="Totals" className="h-fit rounded-lg border border-border bg-surface p-4 text-sm">
          <h3 className="mb-3 font-semibold">Totals</h3>
          {preview.tooLarge ? <p role="alert" className="text-danger">An amount is too large to add up safely.</p>
            : !preview.totals ? <p className="text-muted">Fix the highlighted fields to see the totals.</p> : (
              <dl className="space-y-1.5 tabular-nums">
                <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{money(preview.totals.subtotalMinor, currency)}</dd></div>
                {preview.totals.discountMinor > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>−{money(preview.totals.discountMinor, currency)}</dd></div>}
                {preview.totals.taxMinor > 0 && <div className="flex justify-between"><dt className="text-muted">Tax</dt><dd>{money(preview.totals.taxMinor, currency)}</dd></div>}
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd data-testid="quote-total">{money(preview.totals.totalMinor, currency)}</dd></div>
              </dl>
            )}
          <p className="mt-3 text-xs text-muted">This is a preview. The server recalculates everything when you save.</p>
        </aside>
      </div>

      {problems.length > 0 && !dirty && (
        <div role="note" className="rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning">
          <p className="font-medium">Before this can be marked as sent:</p>
          <ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <Button onClick={save} loading={pending} disabled={!dirty}>Save draft</Button>
        {dirty ? <span role="status" className="text-sm text-warning">Unsaved changes. Save before sharing or sending.</span> : null}
        <p role={message?.tone === "error" ? "alert" : "status"} className={`text-sm ${message?.tone === "error" ? "text-danger" : "text-success"}`}>{message?.text}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-4">
        <ButtonLink href={pdfHref} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm" aria-disabled={dirty || undefined} onClick={blocked}>Download PDF</ButtonLink>
        {shareUrl && <ButtonLink href={shareUrl} target="_blank" rel="noopener noreferrer" variant="secondary" size="sm" aria-disabled={dirty || undefined} onClick={blocked}>Send on WhatsApp</ButtonLink>}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {dirty || problems.length > 0 || hasErrors ? <Button size="sm" disabled>Mark as sent</Button>
            : <ActionButton action={() => sendQuotationAction(id)} label="Mark as sent" variant="primary" confirm="Mark as sent? The quotation is frozen and the inquiry moves to Quotation Sent." />}
          <ActionButton action={() => deleteDraftQuotationAction(id)} label="Delete draft" variant="ghost" confirm="Delete this draft?" />
        </span>
        <p className="w-full text-xs text-muted">Opening WhatsApp or the PDF does not send or change anything. Send the quotation to the customer yourself, then press “Mark as sent”.</p>
      </div>
    </div>
  );
}
