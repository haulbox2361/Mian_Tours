"use client";

import { Fragment } from "react";
import { Button, ButtonLink, Field, Input, Textarea } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { describeAdjustment, type AdjustmentLine } from "@/lib/pricing";
import type { EstimateGroup, Estimate } from "@/lib/planner-estimate";
import { Notice, StepHeading } from "./bits";

export type Contact = { fullName: string; phone: string; whatsappNumber: string; email: string; specialRequirements: string };

const GROUP_TITLE: Record<EstimateGroup, string> = { accommodation: "Accommodation", transport: "Transportation", meals: "Meals", services: "Additional services" };
const GROUPS: EstimateGroup[] = ["accommodation", "transport", "meals", "services"];

export type CodeControls = {
  value: string; onChange: (v: string) => void; onApply: () => void; onRemove: () => void;
  busy: boolean; applied: string | null; message: string | null;
};

type Props = {
  estimate: Estimate; contact: Contact; onContact: (c: Contact) => void; fieldErrors: Record<string, string[]>; formError?: string;
  submitting: boolean; onSubmit: (honeypot: string) => void; whatsappHref: string | null; headingRef: React.Ref<HTMLHeadingElement>;
  code: CodeControls;
};

const first = (e?: string[]) => e?.[0];

export function StepEstimate({ estimate, contact, onContact, fieldErrors, formError, submitting, onSubmit, whatsappHref, headingRef, code }: Props) {
  const money = (n: number) => formatMoney(n, estimate.currency);
  const set = (k: keyof Contact) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onContact({ ...contact, [k]: e.target.value });
  const priced = estimate.lines.some((l) => l.totalMinor !== null);
  const hasAdjustments = estimate.charges.length + estimate.discounts.length + estimate.taxes.length > 0;

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Your estimated cost" description="Calculated by our system from the current rates. It updates if you change your trip." />

      {estimate.lines.length === 0 ? (
        <Notice>You have not chosen any hotels, vehicles or services, so there is nothing to price yet. You can still send your plan and our team will prepare a quotation.</Notice>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">Estimated cost breakdown</caption>
            <thead className="bg-surface-alt text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="px-4 py-3 font-medium">Item</th><th scope="col" className="px-4 py-3 text-right font-medium">Amount</th></tr>
            </thead>
            <tbody>
              {GROUPS.map((g) => {
                const lines = estimate.lines.filter((l) => l.group === g);
                if (lines.length === 0) return null;
                return (
                  <Fragment key={g}>
                    <tr className="border-t border-border bg-surface-warm"><th scope="rowgroup" colSpan={2} className="px-4 py-2 text-left font-semibold">{GROUP_TITLE[g]}</th></tr>
                    {lines.map((l, i) => (
                      <tr key={`${g}-${i}`} className="border-t border-border align-top">
                        <td className="px-4 py-3"><p className="font-medium">{l.label}</p><p className="text-muted">{l.detail}{l.parts.length > 1 ? ` · ${l.parts.map((p) => `${p.units} × ${money(p.unitPriceMinor)}`).join(" + ")}` : l.unitPriceMinor !== null && l.units > 0 ? ` · ${money(l.unitPriceMinor)} each` : ""}</p></td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">{l.totalMinor === null ? <span className="text-warning">To be quoted</span> : money(l.totalMinor)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-border"><td className="px-4 py-2 text-right text-muted">{GROUP_TITLE[g]} subtotal</td><td className="px-4 py-2 text-right tabular-nums">{money(estimate.subtotals[g])}</td></tr>
                  </Fragment>
                );
              })}
              {hasAdjustments && (
                <>
                  <tr className="border-t border-border"><td className="px-4 py-2 text-right font-medium">Subtotal</td><td className="px-4 py-2 text-right font-medium tabular-nums">{money(estimate.baseSubtotalMinor)}</td></tr>
                  <AdjustmentRows title="Other charges" lines={estimate.charges} sign="+" money={money} />
                  <AdjustmentRows title="Discounts" lines={estimate.discounts} sign="−" money={money} />
                  <AdjustmentRows title="Taxes" lines={estimate.taxes} sign="+" money={money} />
                </>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border-strong bg-surface-alt"><th scope="row" className="px-4 py-4 text-left text-base font-semibold">{estimate.hasQuoteItems ? "Estimated total (priced items only)" : "Estimated total"}</th><td className="px-4 py-4 text-right text-xl font-semibold tabular-nums">{priced ? money(estimate.grandTotalMinor) : "—"}</td></tr>
              {estimate.perPersonMinor !== null && <tr><th scope="row" className="px-4 py-3 text-left font-normal text-muted">About {money(estimate.perPersonMinor)} per person ({estimate.travellers} traveller{estimate.travellers === 1 ? "" : "s"})</th><td /></tr>}
            </tfoot>
          </table>
        </div>
      )}

      {estimate.hasQuoteItems && (
        <Notice tone="warning" className="mt-4"><p className="font-medium">Some items will be quoted by our team and are not in the total:</p><ul className="mt-1 list-disc pl-5">{estimate.quoteNotes.map((n) => <li key={n}>{n}</li>)}</ul></Notice>
      )}
      <p className="mt-4 text-sm text-muted">{estimate.disclaimer}</p>

      <div className="mt-8 max-w-md">
        <label htmlFor="discount-code" className="mb-1.5 block text-sm font-medium">Discount code (optional)</label>
        <div className="flex gap-2">
          <Input id="discount-code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={32} value={code.value} onChange={(e) => code.onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); code.onApply(); } }} disabled={code.busy} aria-describedby="discount-code-status" />
          <Button type="button" variant="secondary" onClick={code.onApply} loading={code.busy}>Apply</Button>
        </div>
        <p id="discount-code-status" role="status" className={`mt-2 text-sm ${code.applied ? "text-success" : "text-danger"}`}>
          {code.applied ? <>Code <strong>{code.applied}</strong> applied. <button type="button" className="underline underline-offset-2" onClick={code.onRemove}>Remove</button></> : code.message}
        </p>
      </div>

      <form className="mt-10 space-y-5 rounded-lg border border-border bg-surface p-5 sm:p-6" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(String(new FormData(e.currentTarget).get("website") ?? "")); }}>
        <h3 className="text-h3 font-semibold">Send us your plan</h3>
        <p className="text-sm text-muted">No account needed. Sending your plan is a request, not a booking: our team reviews it, contacts you and sends a quotation. Nothing is charged online.</p>
        {/* Honeypot: hidden from people and assistive tech; bots tend to fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
        {formError && <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm text-danger">{formError}</p>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Full name" required error={first(fieldErrors.fullName)}><Input autoComplete="name" value={contact.fullName} onChange={set("fullName")} /></Field>
          <Field label="Phone number" required error={first(fieldErrors.phone)} hint="We will call you on this number"><Input type="tel" inputMode="tel" autoComplete="tel" placeholder="+92 300 1234567" value={contact.phone} onChange={set("phone")} /></Field>
          <Field label="WhatsApp number" error={first(fieldErrors.whatsappNumber)} hint="Only if different from your phone"><Input type="tel" inputMode="tel" value={contact.whatsappNumber} onChange={set("whatsappNumber")} /></Field>
          <Field label="Email (optional)" error={first(fieldErrors.email)}><Input type="email" autoComplete="email" value={contact.email} onChange={set("email")} /></Field>
        </div>
        <Field label="Additional requirements (optional)" error={first(fieldErrors.specialRequirements)}><Textarea placeholder="Dietary needs, mobility needs, celebrations, hotels you prefer…" value={contact.specialRequirements} onChange={set("specialRequirements")} /></Field>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button type="submit" size="lg" loading={submitting} className="w-full sm:w-auto">Send Inquiry</Button>
          {whatsappHref && <ButtonLink href={whatsappHref} target="_blank" rel="noopener noreferrer" variant="secondary" size="lg" className="w-full sm:w-auto">Send plan on WhatsApp</ButtonLink>}
        </div>
        {whatsappHref && <p className="text-xs text-muted">WhatsApp opens with your plan ready to send. It does not save an inquiry or confirm anything.</p>}
      </form>
    </section>
  );
}

function AdjustmentRows({ title, lines, sign, money }: { title: string; lines: AdjustmentLine[]; sign: "+" | "−"; money: (n: number) => string }) {
  if (lines.length === 0) return null;
  return (
    <>
      <tr className="border-t border-border bg-surface-warm"><th scope="rowgroup" colSpan={2} className="px-4 py-2 text-left font-semibold">{title}</th></tr>
      {lines.map((l) => (
        <tr key={l.id} className="border-t border-border align-top">
          <td className="px-4 py-3"><p className="font-medium">{l.name}</p><p className="text-muted">{describeAdjustment(l, GROUP_TITLE)}{l.fromCode ? " · discount code" : ""}</p></td>
          <td className="px-4 py-3 text-right font-medium tabular-nums">{sign}{money(l.amountMinor)}</td>
        </tr>
      ))}
    </>
  );
}
