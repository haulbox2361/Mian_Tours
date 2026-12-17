"use client";

import { formatMoney, plural } from "@/lib/format";
import {
  SERVICE_UNIT_LABEL, baseRate, defaultServiceQuantity, maxServiceQuantity, nightsBetween, isRealIsoDate,
  type CatService, type PlannerCatalog, type TripPlan,
} from "@/lib/planner";
import { ChoiceCard, Qty, StepHeading, FieldError } from "./bits";

type Props = {
  catalog: PlannerCatalog; plan: TripPlan; errors: Record<string, string>; headingRef: React.Ref<HTMLHeadingElement>;
  onChange: (services: TripPlan["services"]) => void;
};

const GROUPS: { title: string; categories: string[] }[] = [
  { title: "Meals", categories: ["breakfast", "lunch", "dinner"] },
  { title: "Guides & sightseeing", categories: ["guide", "sightseeing"] },
  { title: "Adventure & evenings", categories: ["adventure", "bonfire"] },
  { title: "Transfers", categories: ["airport_transfer"] },
  { title: "Other services", categories: ["other"] },
];

const QTY_LABEL: Record<string, string> = { per_person: "Times (per person)", per_day: "Days", per_trip: "Trips", per_unit: "Quantity" };

export function StepServices({ catalog, plan, errors, headingRef, onChange }: Props) {
  const tripDays = isRealIsoDate(plan.departureDate) && isRealIsoDate(plan.returnDate) && plan.returnDate >= plan.departureDate ? nightsBetween(plan.departureDate, plan.returnDate) + 1 : 1;
  const onTrip = new Set(plan.stops.map((s) => s.destinationId));
  const offered = catalog.services.filter((s) => s.destinationId === null || onTrip.has(s.destinationId));
  const destName = (id: string | null) => catalog.destinations.find((d) => d.id === id)?.name;

  const toggle = (svc: CatService) => {
    const has = plan.services.some((s) => s.serviceId === svc.id);
    onChange(has ? plan.services.filter((s) => s.serviceId !== svc.id) : [...plan.services, { serviceId: svc.id, quantity: defaultServiceQuantity(svc, tripDays) }]);
  };
  const setQty = (svc: CatService, quantity: number) => onChange(plan.services.map((s) => (s.serviceId === svc.id ? { ...s, quantity } : s)));

  const groups = GROUPS.map((g) => ({ ...g, items: offered.filter((s) => g.categories.includes(s.category)) })).filter((g) => g.items.length > 0);

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Anything else to add?" description="Meals, guides and extras are optional. Choose what you would like us to arrange." />
      {groups.length === 0 ? (
        <p className="rounded-md bg-surface-alt px-4 py-3 text-sm text-muted">No extra services are listed online yet. Continue and tell us what you need in your inquiry.</p>
      ) : (
        <div className="space-y-10">
          {groups.map((g) => (
            <fieldset key={g.title}>
              <legend className="mb-3 text-h3 font-semibold">{g.title}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {g.items.map((svc) => {
                  const sel = plan.services.find((s) => s.serviceId === svc.id);
                  const price = baseRate(svc.rates);
                  return (
                    <div key={svc.id}>
                      <ChoiceCard type="checkbox" checked={Boolean(sel)} onChange={() => toggle(svc)}>
                        <div className="p-4">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-semibold">{svc.name}</p>
                            {price !== null && <p className="shrink-0 text-sm font-medium">{formatMoney(price, catalog.currency)} <span className="font-normal text-muted">{SERVICE_UNIT_LABEL[svc.pricingUnit]}</span></p>}
                          </div>
                          {svc.description && <p className="mt-1 text-sm text-muted">{svc.description}</p>}
                          {svc.destinationId && <p className="mt-1 text-xs text-muted">Available in {destName(svc.destinationId)}</p>}
                        </div>
                      </ChoiceCard>
                      {sel && (
                        <div className="mt-2 flex items-center justify-between gap-3 rounded-md bg-surface-warm px-4 py-3">
                          <span className="text-sm">{QTY_LABEL[svc.pricingUnit]}</span>
                          <Qty label={`${svc.name} quantity`} value={sel.quantity} min={1} max={maxServiceQuantity(svc, tripDays)} onChange={(n) => setQty(svc, n)} />
                        </div>
                      )}
                      <FieldError>{errors[`services.${svc.id}`]}</FieldError>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {plan.services.length > 0 && <p className="mt-6 text-sm text-muted">{plural(plan.services.length, "service")} selected. Per-person prices are multiplied by your {plural(plan.adults + plan.children, "traveller")}.</p>}
    </section>
  );
}
