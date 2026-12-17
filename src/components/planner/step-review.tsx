"use client";

import { Badge, Button } from "@/components/ui";
import { formatDate, plural } from "@/lib/format";
import { STEPS, nightsBetween, stepForPath, travellersOf, type PlanIssue, type PlannerCatalog, type TripPlan } from "@/lib/planner";
import { modelLabel } from "./step-transport";
import { Notice, StepHeading } from "./bits";

type Props = {
  catalog: PlannerCatalog; plan: TripPlan; issues: PlanIssue[]; headingRef: React.Ref<HTMLHeadingElement>; onEdit: (step: number) => void;
};

function Block({ title, step, onEdit, children }: { title: string; step: number; onEdit: (s: number) => void; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{title}</h3>
        <Button variant="ghost" size="sm" onClick={() => onEdit(step)} aria-label={`Edit ${title.toLowerCase()}`}>Edit</Button>
      </div>
      <div className="mt-3 space-y-2 text-sm">{children}</div>
    </section>
  );
}
const None = ({ children }: { children: React.ReactNode }) => <p className="text-muted">{children}</p>;

export function StepReview({ catalog, plan, issues, headingRef, onEdit }: Props) {
  const city = catalog.cities.find((c) => c.id === plan.departureCity)?.name ?? "—";
  const dest = (id: string) => catalog.destinations.find((d) => d.id === id)?.name ?? "Destination";
  const datesOk = plan.departureDate && plan.returnDate && plan.returnDate >= plan.departureDate;
  const nights = datesOk ? nightsBetween(plan.departureDate, plan.returnDate) : 0;
  const vehicle = plan.vehicle ? catalog.vehicles.find((v) => v.id === plan.vehicle!.vehicleId) : undefined;

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Review your trip" description="Check everything below. You can change any part before we build your itinerary." />

      {issues.length > 0 && (
        <Notice tone="danger" role="alert" className="mb-6">
          <p className="font-medium">Please fix these before continuing:</p>
          <ul className="mt-2 space-y-1">
            {issues.map((i, n) => (
              <li key={n}>{i.message} <button type="button" className="underline underline-offset-2" onClick={() => onEdit(stepForPath(i.path))}>Go to {STEPS[stepForPath(i.path) - 1]?.label.toLowerCase()}</button></li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Block title="Route" step={1} onEdit={onEdit}>
          <p className="font-medium">{[city, ...plan.stops.map((s) => dest(s.destinationId)), city].join(" → ")}</p>
        </Block>
        <Block title="Dates & travellers" step={2} onEdit={onEdit}>
          {datesOk ? <p>{formatDate(plan.departureDate)} – {formatDate(plan.returnDate)} <span className="text-muted">({plural(nights, "night")})</span></p> : <None>Dates not chosen</None>}
          <p>{plural(plan.adults, "adult")}{plan.children ? `, ${plural(plan.children, "child", "children")}` : ""} <span className="text-muted">({plural(travellersOf(plan), "traveller")})</span></p>
          <ul className="text-muted">{plan.stops.map((s) => <li key={s.destinationId}>{dest(s.destinationId)}: {plural(s.nights, "night")}</li>)}</ul>
        </Block>
        <Block title="Accommodation" step={3} onEdit={onEdit}>
          {plan.stays.length === 0 ? <None>None chosen. Not included in your estimate.</None> : plan.stays.map((st) => {
            const hotel = catalog.hotels.find((h) => h.id === st.hotelId);
            return (
              <div key={st.destinationId}>
                <p className="font-medium">{dest(st.destinationId)}: {hotel?.name}</p>
                <p className="text-muted">{st.rooms.map((r) => `${r.quantity} × ${hotel?.rooms.find((x) => x.id === r.roomTypeId)?.name}`).join(", ")}</p>
              </div>
            );
          })}
        </Block>
        <Block title="Transport" step={4} onEdit={onEdit}>
          {!plan.vehicle || !vehicle ? <None>None chosen. Not included in your estimate.</None> : (
            <>
              <p className="font-medium">{plan.vehicle.count} × {vehicle.name}</p>
              <p className="text-muted">{modelLabel(vehicle, plan.vehicle.pricingModel, catalog.currency)}</p>
              {(plan.vehicle.pricingModel === "per_km" || plan.vehicle.pricingModel === "custom_quote") && <Badge tone="warning">To be quoted</Badge>}
            </>
          )}
        </Block>
        <Block title="Services" step={5} onEdit={onEdit}>
          {plan.services.length === 0 ? <None>None chosen.</None> : (
            <ul className="space-y-1">{plan.services.map((s) => {
              const svc = catalog.services.find((x) => x.id === s.serviceId);
              return <li key={s.serviceId}>{svc?.name} <span className="text-muted">× {s.quantity}</span></li>;
            })}</ul>
          )}
        </Block>
      </div>
    </section>
  );
}
