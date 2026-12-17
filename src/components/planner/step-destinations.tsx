"use client";

import { SmartImage } from "@/components/site/smart-image";
import { Badge } from "@/components/ui";
import { PLANNER_LIMITS, type PlannerCatalog, type TripPlan } from "@/lib/planner";
import { FieldError, StepHeading } from "./bits";

type Props = {
  catalog: PlannerCatalog; plan: TripPlan; error?: string; headingRef: React.Ref<HTMLHeadingElement>;
  onChange: (stops: TripPlan["stops"]) => void;
};

export function StepDestinations({ catalog, plan, error, headingRef, onChange }: Props) {
  const chosen = new Set(plan.stops.map((s) => s.destinationId));
  const full = plan.stops.length >= PLANNER_LIMITS.maxStops;
  const name = (id: string) => catalog.destinations.find((d) => d.id === id)?.name ?? "Destination";

  const add = (id: string) => onChange([...plan.stops, { destinationId: id, nights: 0 }]);
  const remove = (id: string) => onChange(plan.stops.filter((s) => s.destinationId !== id));
  const move = (index: number, by: -1 | 1) => {
    const next = [...plan.stops];
    const to = index + by;
    if (to < 0 || to >= next.length) return;
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next);
  };

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Where would you like to go?" description="Choose one or more destinations, then put them in the order you want to visit." />

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <ul className="grid gap-4 sm:grid-cols-2" aria-label="Available destinations">
          {catalog.destinations.map((d) => {
            const on = chosen.has(d.id);
            return (
              <li key={d.id} className={`overflow-hidden rounded-lg border bg-surface transition ${on ? "border-brand ring-2 ring-brand/25" : "border-border"}`}>
                <SmartImage src={d.coverImageUrl} alt="" className="h-36 w-full" />
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-lg font-semibold tracking-tight">{d.name}</h3>
                    {on && <Badge tone="brand">Stop {plan.stops.findIndex((s) => s.destinationId === d.id) + 1}</Badge>}
                  </div>
                  {d.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{d.summary}</p>}
                  <button
                    type="button" aria-pressed={on} disabled={!on && full}
                    onClick={() => (on ? remove(d.id) : add(d.id))}
                    className={`mt-4 inline-flex h-10 w-full items-center justify-center rounded-full border px-5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${on ? "border-brand bg-brand-soft text-brand" : "border-control-border bg-surface hover:bg-surface-alt"}`}
                  >
                    {on ? `Added ✓ Remove ${d.name}` : `Add ${d.name}`}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <aside aria-label="Your route" className="h-fit rounded-lg border border-border bg-surface-warm p-5 lg:sticky lg:top-24">
          <h3 className="text-base font-semibold">Your route</h3>
          {plan.stops.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No destinations yet. Add at least one to continue.</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {plan.stops.map((s, i) => (
                <li key={s.destinationId} className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-sm shadow-sm">
                  <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-on-brand">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{name(s.destinationId)}</span>
                  <button type="button" aria-label={`Move ${name(s.destinationId)} up`} disabled={i === 0} onClick={() => move(i, -1)} className="size-8 rounded-full hover:bg-surface-alt disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Move ${name(s.destinationId)} down`} disabled={i === plan.stops.length - 1} onClick={() => move(i, 1)} className="size-8 rounded-full hover:bg-surface-alt disabled:opacity-30">↓</button>
                  <button type="button" aria-label={`Remove ${name(s.destinationId)} from route`} onClick={() => remove(s.destinationId)} className="size-8 rounded-full text-danger hover:bg-danger-soft">✕</button>
                </li>
              ))}
            </ol>
          )}
          {plan.stops.length > 0 && <p className="mt-3 text-xs text-muted">Your trip starts at your departure city, visits these in order, and returns.</p>}
          {full && <p className="mt-3 text-xs text-muted">You have reached the limit of {PLANNER_LIMITS.maxStops} destinations.</p>}
          <FieldError>{error}</FieldError>
        </aside>
      </div>
    </section>
  );
}
