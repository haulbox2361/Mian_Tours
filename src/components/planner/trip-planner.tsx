"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { previewTripAction, submitTripAction } from "@/app/(site)/plan-your-trip/actions";
import { Button, ButtonLink } from "@/components/ui";
import { formatMoney, plural } from "@/lib/format";
import {
  buildPlanWhatsAppMessage, normalizePlan, stepForPath, validatePlan,
  type PlannerCatalog, type TripPlan,
} from "@/lib/planner";
import type { TripInquiryResult, TripPreview } from "@/server/planner/trip";
import { whatsappLink } from "@/lib/whatsapp";
import { Notice, Stepper } from "./bits";
import { LiveEstimate } from "./live-estimate";
import { StepDestinations } from "./step-destinations";
import { StepEstimate, type CodeControls, type Contact } from "./step-estimate";
import { StepItinerary } from "./step-itinerary";
import { StepReview } from "./step-review";
import { StepServices } from "./step-services";
import { StepStay } from "./step-stay";
import { StepTransport } from "./step-transport";
import { StepTravel } from "./step-travel";

type Props = { catalog: PlannerCatalog; whatsappNumber: string | null; today: string };

const EMPTY_PLAN: TripPlan = {
  departureCity: "", departureDate: "", returnDate: "", adults: 2, children: 0, stops: [], stays: [], vehicle: null, services: [],
};
const EMPTY_CONTACT: Contact = { fullName: "", phone: "", whatsappNumber: "", email: "", specialRequirements: "" };
const LAST_STEP = 8;

type SubmitState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "error"; error: string; fieldErrors: Record<string, string[]> }
  | { status: "done"; result: TripInquiryResult };

const firstByPath = (issues: { path: string; message: string }[]) => {
  const out: Record<string, string> = {};
  for (const i of issues) out[i.path] ??= i.message;
  return out;
};

export function TripPlanner({ catalog, whatsappNumber, today }: Props) {
  const [plan, setPlan] = useState<TripPlan>(EMPTY_PLAN);
  const [step, setStep] = useState(1);
  const [reached, setReached] = useState(1);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ key: string; data: TripPreview } | null>(null);
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT);
  const [submit, setSubmit] = useState<SubmitState>({ status: "idle" });
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);

  // Move focus to the new step's heading (and scroll it into view) whenever the step changes, but not on first load.
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    headingRef.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rootRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [step, submit.status]);

  const issues = useMemo(() => validatePlan(plan, catalog, today), [plan, catalog, today]);
  const issuesFor = (n: number) => issues.filter((i) => stepForPath(i.path) === n);
  const planKey = JSON.stringify({ plan, code: appliedCode });

  const update = (patch: Partial<TripPlan>) => setPlan((p) => normalizePlan({ ...p, ...patch }, catalog, p));
  const go = (n: number) => { setStep(n); setReached((r) => Math.max(r, n)); setServerError(null); setSubmit((s) => (s.status === "error" ? { status: "idle" } : s)); };

  /** Asks the server for the itinerary and estimate. Reuses the last answer when nothing has changed. */
  async function ensurePreview(target: number) {
    if (issues.length) { setShowErrors(true); go(stepForPath(issues[0].path)); return; }
    if (preview?.key === planKey) { go(target); return; }
    setBusy(true); setServerError(null);
    const res = await previewTripAction(plan, appliedCode);
    setBusy(false);
    if (res.ok) {
      let key = planKey;
      if (appliedCode && res.data.estimate.codeStatus !== "applied") {
        // The trip changed and the code no longer applies to it: say so rather than silently dropping the discount.
        setAppliedCode(null); setCodeMessage("Your discount code no longer applies to this trip.");
        key = JSON.stringify({ plan, code: null });
      }
      setPreview({ key, data: res.data });
      setIdempotencyKey(crypto.randomUUID()); // a changed plan is a new inquiry
      go(target);
      return;
    }
    setServerError(res.error);
    const badStep = Number(res.fieldErrors?._step?.[0]);
    if (badStep >= 1 && badStep <= 5) { setShowErrors(true); go(badStep); setServerError(res.error); }
  }

  /** Applies (or removes) a discount code. The server decides; an invalid code leaves the current estimate untouched. */
  async function changeCode(code: string | null) {
    if (code !== null && !code.trim()) { setCodeMessage("Enter a discount code first."); return; }
    setCodeBusy(true); setCodeMessage(null);
    const res = await previewTripAction(plan, code);
    setCodeBusy(false);
    if (!res.ok) { setCodeMessage(res.error); return; }
    if (code !== null && res.data.estimate.codeStatus !== "applied") { setCodeMessage("That discount code is not valid for this trip."); return; }
    const next = code === null ? null : code.trim();
    setAppliedCode(next);
    if (code === null) setCodeInput("");
    setPreview({ key: JSON.stringify({ plan, code: next }), data: res.data });
    setIdempotencyKey(crypto.randomUUID());
  }
  const codeControls: CodeControls = {
    value: codeInput, onChange: (v) => { setCodeInput(v); setCodeMessage(null); }, onApply: () => void changeCode(codeInput),
    onRemove: () => void changeCode(null), busy: codeBusy, applied: appliedCode, message: codeMessage,
  };

  async function onNext() {
    if (step <= 5) {
      if (issuesFor(step).length) { setShowErrors(true); return; }
      setShowErrors(false);
      go(step + 1);
    } else if (step === 6) await ensurePreview(7);
    else if (step === 7) go(8);
  }

  async function onStepperGo(n: number) {
    if (n <= 6) go(n);
    else await ensurePreview(n);
  }

  async function onSubmit(honeypot: string) {
    if (!preview) return;
    setSubmit({ status: "sending" });
    const res = await submitTripAction({ plan, ...contact, discountCode: appliedCode, idempotencyKey, website: honeypot });
    if (res.ok) { setSubmit({ status: "done", result: res.data }); return; }
    const badStep = Number(res.fieldErrors?._step?.[0]);
    if (badStep >= 1 && badStep <= 5) { setPreview(null); setShowErrors(true); go(badStep); setServerError(res.error); return; }
    setSubmit({ status: "error", error: res.error, fieldErrors: res.fieldErrors ?? {} });
  }

  function reset() {
    setCodeInput(""); setAppliedCode(null); setCodeMessage(null);
    setPlan(EMPTY_PLAN); setContact(EMPTY_CONTACT); setPreview(null); setSubmit({ status: "idle" });
    setStep(1); setReached(1); setShowErrors(false); setServerError(null); setIdempotencyKey(crypto.randomUUID());
  }

  const money = (n: number) => formatMoney(n, catalog.currency);
  const estimateText = (e: TripPreview["estimate"] | undefined) =>
    e && e.lines.some((l) => l.totalMinor !== null) ? `${money(e.grandTotalMinor)}${e.hasQuoteItems ? " (plus items to be quoted)" : ""}` : null;

  // ----- Success -----
  if (submit.status === "done") {
    const r = submit.result;
    const wa = whatsappLink(whatsappNumber, buildPlanWhatsAppMessage(plan, catalog, {
      reference: r.reference, customerName: contact.fullName.trim(), estimateText: estimateText(preview?.data.estimate), discountCode: appliedCode,
      specialRequirements: contact.specialRequirements.trim() || null, kind: "quotation_request",
    }));
    return (
      <div ref={rootRef} role="status" className="mx-auto max-w-2xl rounded-lg border border-success/30 bg-success-soft p-6 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="text-h2 font-semibold text-success outline-none">Inquiry received</h2>
        <p className="mt-3">Thank you{contact.fullName.trim() ? `, ${contact.fullName.trim().split(" ")[0]}` : ""}. Your reference is:</p>
        <p className="mt-1 select-all text-2xl font-semibold tracking-wide">{r.reference}</p>
        {r.estimatedTotalMinor !== null && <p className="mt-4 text-sm"><span className="text-muted">Estimated total:</span> <strong>{formatMoney(r.estimatedTotalMinor, r.currencyCode)}</strong></p>}
        <p className="mt-5 text-sm text-muted">This is an inquiry, not a confirmed booking. Our team will review your plan, check availability and contact you with a quotation. Please keep your reference.</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {wa && <ButtonLink href={wa} target="_blank" rel="noopener noreferrer">Request a quotation on WhatsApp</ButtonLink>}
          <Button variant="secondary" onClick={reset}>Plan another trip</Button>
        </div>
      </div>
    );
  }

  // ----- Steps -----
  const stepErrors = firstByPath(step <= 2 && !showErrors ? [] : issuesFor(step));
  const stayErrors = firstByPath(issuesFor(3)); // choices made on these screens can be wrong immediately, so always show
  const vehicleError = firstByPath(issuesFor(4)).vehicle;
  const serviceErrors = firstByPath(issuesFor(5));

  const whatsappHref = preview && whatsappLink(whatsappNumber, buildPlanWhatsAppMessage(plan, catalog, {
    customerName: contact.fullName.trim() || undefined, estimateText: estimateText(preview.data.estimate), discountCode: appliedCode,
    specialRequirements: contact.specialRequirements.trim() || null,
  }));
  const submitErrors = submit.status === "error" ? submit.fieldErrors : {};

  return (
    <div ref={rootRef} className="scroll-mt-24">
      <Stepper current={step} reached={reached} onGo={onStepperGo} />

      {step === 1 && <StepDestinations catalog={catalog} plan={plan} headingRef={headingRef} error={stepErrors.stops} onChange={(stops) => update({ stops })} />}
      {step === 2 && <StepTravel catalog={catalog} plan={plan} today={today} headingRef={headingRef} errors={stepErrors} onChange={update} />}
      {step === 3 && <StepStay catalog={catalog} plan={plan} headingRef={headingRef} errors={stayErrors} onChange={(stays) => update({ stays })} />}
      {step === 4 && <StepTransport catalog={catalog} plan={plan} headingRef={headingRef} error={vehicleError} onChange={(vehicle) => update({ vehicle })} />}
      {step === 5 && <StepServices catalog={catalog} plan={plan} headingRef={headingRef} errors={serviceErrors} onChange={(services) => update({ services })} />}
      {step === 6 && <StepReview catalog={catalog} plan={plan} issues={issues} headingRef={headingRef} onEdit={go} />}
      {step === 7 && preview && <StepItinerary itinerary={preview.data.itinerary} headingRef={headingRef} />}
      {step === 8 && preview && (
        <StepEstimate
          estimate={preview.data.estimate} contact={contact} onContact={setContact} fieldErrors={submitErrors}
          formError={submit.status === "error" ? submit.error : undefined} submitting={submit.status === "sending"}
          onSubmit={onSubmit} whatsappHref={whatsappHref} headingRef={headingRef} code={codeControls}
        />
      )}

      <LiveEstimate plan={plan} enabled={step >= 3 && step <= 6 && issues.length === 0} />

      {serverError && <Notice tone="danger" role="alert" className="mt-6">{serverError}</Notice>}
      {step <= 5 && showErrors && issuesFor(step).length > 0 && (
        <Notice tone="danger" role="alert" className="mt-6">Please fix the highlighted items to continue.</Notice>
      )}

      <div className="mt-10 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-between">
        <div>{step > 1 && <Button variant="secondary" onClick={() => go(step - 1)} className="w-full sm:w-auto">Back</Button>}</div>
        {step < LAST_STEP && (
          <Button size="lg" onClick={onNext} loading={busy} className="w-full sm:w-auto">
            {step === 6 ? "Generate my itinerary" : step === 7 ? "See my estimate" : "Continue"}
          </Button>
        )}
      </div>
      {step === 1 && plan.stops.length > 0 && <p className="mt-3 text-right text-sm text-muted">{plural(plan.stops.length, "destination")} selected</p>}
    </div>
  );
}
