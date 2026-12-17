"use client";

import { useActionState, useState } from "react";
import { reserveSeatAction, type ReserveState } from "@/app/(site)/tours/[slug]/actions";
import { Button, ButtonLink, Field, Input, Textarea } from "@/components/ui";
import { formatMoney, plural } from "@/lib/format";
import { whatsappLink } from "@/lib/whatsapp";
import { buildGroupBookingMessage } from "@/lib/whatsapp-messages";

type Props = {
  tourSlug: string; idempotencyKey: string; seatsRemaining: number;
  pricePerPersonMinor: number; currencyCode: string; whatsappNumber?: string | null;
};

const first = (e?: string[]) => e?.[0];

export function ReserveForm({ tourSlug, idempotencyKey, seatsRemaining, pricePerPersonMinor, currencyCode, whatsappNumber }: Props) {
  const [state, action, pending] = useActionState<ReserveState, FormData>(reserveSeatAction, { status: "idle" });
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const travellers = Math.max(0, adults) + Math.max(0, children);
  const fe = state.status === "error" ? state.fieldErrors : undefined;

  if (state.status === "success") {
    const r = state.reservation;
    const wa = whatsappLink(whatsappNumber, buildGroupBookingMessage({
      reference: r.reference, customerName: r.customerName, tourTitle: r.tourTitle, destination: r.destinationName, departureCity: r.departureCity,
      departureDate: r.departureDate, returnDate: r.returnDate, adults: r.adults, children: r.children,
      pricePerPerson: { amountMinor: r.pricePerPersonMinor, currency: r.currencyCode }, total: { amountMinor: r.totalMinor, currency: r.currencyCode },
      specialRequirements: r.specialRequirements,
    }));
    return (
      <div role="status" className="rounded-lg border border-success/30 bg-success-soft p-6 sm:p-8">
        <h3 className="text-h3 font-semibold text-success">Request received</h3>
        <p className="mt-2 text-foreground">Thank you. Your reference is:</p>
        <p className="mt-1 select-all text-2xl font-semibold tracking-wide">{r.reference}</p>
        <dl className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Tour</dt><dd className="font-medium">{r.tourTitle}</dd></div>
          <div><dt className="text-muted">Travellers</dt><dd className="font-medium">{r.seats}</dd></div>
          <div><dt className="text-muted">Estimated total</dt><dd className="font-medium">{formatMoney(r.totalMinor, r.currencyCode)}</dd></div>
        </dl>
        <p className="mt-5 text-sm text-muted">This is a request, not a confirmed booking. Our team will contact you to confirm availability and payment details. Your seats are secured once we confirm. Please keep your reference.</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {wa && <ButtonLink href={wa} target="_blank" rel="noopener noreferrer">Send details on WhatsApp</ButtonLink>}
          <a href={`/tours/${tourSlug}`} className="inline-flex h-11 items-center justify-center rounded-full border border-control-border bg-surface px-6 text-[0.9375rem] font-medium transition hover:bg-surface-alt">Make another request</a>
        </div>
      </div>
    );
  }

  return (
    <form action={action} noValidate className="space-y-5" aria-describedby={state.status === "error" ? "reserve-error" : undefined}>
      <input type="hidden" name="tourSlug" value={tourSlug} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {/* Honeypot: hidden from people and assistive tech; bots tend to fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>

      {state.status === "error" && <p id="reserve-error" role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm text-danger">{state.error}</p>}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Full name" required error={first(fe?.fullName)}><Input name="fullName" autoComplete="name" /></Field>
        <Field label="Phone number" required error={first(fe?.phone)} hint="We will call you on this number"><Input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+92 300 1234567" /></Field>
        <Field label="WhatsApp number" error={first(fe?.whatsappNumber)} hint="Only if different from your phone"><Input name="whatsappNumber" type="tel" inputMode="tel" /></Field>
        <Field label="Email (optional)" error={first(fe?.email)}><Input name="email" type="email" autoComplete="email" /></Field>
        <Field label="Adults" required error={first(fe?.adults)}>
          <Input name="adults" type="number" inputMode="numeric" min={1} max={seatsRemaining} value={adults} onChange={(e) => setAdults(Number(e.target.value))} />
        </Field>
        <Field label="Children" error={first(fe?.children)} hint="Children occupy a seat and are priced per person">
          <Input name="children" type="number" inputMode="numeric" min={0} max={seatsRemaining} value={children} onChange={(e) => setChildren(Number(e.target.value))} />
        </Field>
      </div>
      <Field label="Special requirements (optional)" error={first(fe?.specialRequirements)}><Textarea name="specialRequirements" placeholder="Dietary needs, mobility needs, celebrations…" /></Field>

      <div className="rounded-md bg-surface-alt px-4 py-3 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-muted">{plural(travellers, "traveller")} × {formatMoney(pricePerPersonMinor, currencyCode)}</span>
          <span className="text-base font-semibold">{formatMoney(pricePerPersonMinor * travellers, currencyCode)}</span>
        </div>
        <p className="mt-1 text-xs text-muted">Estimate for reference. Final amount and payment details are confirmed by our team.</p>
      </div>

      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">Send Reservation Request</Button>
      <p className="text-xs text-muted">Sending this form does not confirm your booking. Seats are secured when our team confirms your request. No payment is taken online.</p>
    </form>
  );
}
