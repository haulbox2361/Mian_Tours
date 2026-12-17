"use client";

import { Button, Field, Input, Select } from "@/components/ui";
import { formatDate, plural } from "@/lib/format";
import { PLANNER_LIMITS, addDays, isRealIsoDate, nightsBetween, suggestNights, travellersOf, type PlannerCatalog, type TripPlan } from "@/lib/planner";
import { FieldError, Notice, Qty, StepHeading } from "./bits";

type Props = {
  catalog: PlannerCatalog; plan: TripPlan; today: string; errors: Record<string, string>; headingRef: React.Ref<HTMLHeadingElement>;
  onChange: (patch: Partial<TripPlan>) => void;
};

export function StepTravel({ catalog, plan, today, errors, headingRef, onChange }: Props) {
  const datesOk = isRealIsoDate(plan.departureDate) && isRealIsoDate(plan.returnDate) && plan.returnDate >= plan.departureDate;
  const totalNights = datesOk ? nightsBetween(plan.departureDate, plan.returnDate) : null;
  const allocated = plan.stops.reduce((n, s) => n + s.nights, 0);
  const travellers = travellersOf(plan);
  const nameOf = (id: string) => catalog.destinations.find((d) => d.id === id)?.name ?? "Destination";

  const setNights = (index: number, nights: number) => onChange({ stops: plan.stops.map((s, i) => (i === index ? { ...s, nights } : s)) });
  const autoSplit = () => {
    if (totalNights === null) return;
    const split = suggestNights(totalNights, plan.stops.length);
    onChange({ stops: plan.stops.map((s, i) => ({ ...s, nights: split[i] })) });
  };

  // Dates implied by the current split, so the customer can see where each night falls.
  const ranges = plan.stops.map((s, i) => {
    const from = plan.stops.slice(0, i).reduce((n, x) => n + x.nights, 0);
    const short = (offset: number) => formatDate(addDays(plan.departureDate, offset), { day: "numeric", month: "short" });
    return s.nights > 0 && datesOk ? `${short(from)} – ${short(from + s.nights)}` : null;
  });

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Tell us about your travel" description="Your dates and group size help us show only what fits." />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Departure city" required error={errors["trip.departureCity"]}>
          <Select value={plan.departureCity} onChange={(e) => onChange({ departureCity: e.target.value })}>
            <option value="">Select a city</option>
            {catalog.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <div className="hidden sm:block" />
        <Field label="Departure date" required>
          <Input type="date" min={today} value={plan.departureDate} onChange={(e) => onChange({ departureDate: e.target.value })} />
        </Field>
        <Field label="Return date" required>
          <Input type="date" min={plan.departureDate || today} value={plan.returnDate} onChange={(e) => onChange({ returnDate: e.target.value })} />
        </Field>
      </div>
      <FieldError>{errors["trip.dates"]}</FieldError>
      {totalNights !== null && !errors["trip.dates"] && (
        <p className="mt-3 text-sm text-muted">{plural(totalNights, "night")} · {plural(totalNights + 1, "day")}</p>
      )}

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-medium">Adults</p>
          <Qty label="adults" value={plan.adults} min={1} max={PLANNER_LIMITS.maxAdults} onChange={(adults) => onChange({ adults })} />
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Children</p>
          <Qty label="children" value={plan.children} min={0} max={PLANNER_LIMITS.maxChildren} onChange={(children) => onChange({ children })} />
          <p className="mt-2 text-xs text-muted">Children count as travellers for rooms, vehicles and per-person prices.</p>
        </div>
      </div>
      <p className="mt-4 rounded-md bg-surface-alt px-4 py-3 text-sm">Total travellers: <strong>{travellers}</strong></p>
      <FieldError>{errors["trip.travellers"]}</FieldError>

      <div className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-h3 font-semibold">Nights in each destination</h3>
            <p className="mt-1 text-sm text-muted">Every night of your trip is spent in one destination. Use 0 nights for a place you only pass through.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={autoSplit} disabled={totalNights === null}>Split evenly</Button>
        </div>

        {totalNights === null ? (
          <Notice className="mt-4">Choose your departure and return dates above to plan your nights.</Notice>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
              {plan.stops.map((s, i) => (
                <li key={s.destinationId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-medium">{i + 1}. {nameOf(s.destinationId)}</p>
                    {ranges[i] && <p className="text-xs text-muted">{ranges[i]}</p>}
                  </div>
                  <Qty label={`nights in ${nameOf(s.destinationId)}`} value={s.nights} min={0} max={totalNights} onChange={(n) => setNights(i, n)} />
                </li>
              ))}
            </ul>
            <p className={`mt-3 text-sm ${allocated === totalNights ? "text-success" : "text-danger"}`} role="status">
              {allocated === totalNights ? `All ${plural(totalNights, "night")} are planned.` : `${allocated} of ${plural(totalNights, "night")} planned. ${allocated < totalNights ? `${totalNights - allocated} more to place.` : `${allocated - totalNights} too many.`}`}
            </p>
          </>
        )}
        <FieldError>{errors["trip.nights"]}</FieldError>
      </div>
    </section>
  );
}
