"use client";

import { SmartImage } from "@/components/site/smart-image";
import { Badge } from "@/components/ui";
import { formatMoney, plural, rateLabel, titleCase } from "@/lib/format";
import { baseRate, defaultVehicleCount, travellersOf, vehicleModels, type CatVehicle, type PlannerCatalog, type PricingModel, type TripPlan } from "@/lib/planner";
import { ChoiceCard, FieldError, Qty, StepHeading } from "./bits";

type Props = {
  catalog: PlannerCatalog; plan: TripPlan; error?: string; headingRef: React.Ref<HTMLHeadingElement>;
  onChange: (vehicle: TripPlan["vehicle"]) => void;
};

const MODEL_NAME: Record<PricingModel, string> = { per_day: "Per day", per_trip: "Whole trip", per_km: "Per kilometre", custom_quote: "Price on request" };

export function modelLabel(vehicle: CatVehicle, model: PricingModel, currency: string): string {
  const price = baseRate(vehicle.rates.filter((r) => r.model === model));
  if (model === "per_km") return `${MODEL_NAME[model]}${price !== null ? ` (${formatMoney(price, currency)} per km)` : ""} · quoted by our team`;
  return `${MODEL_NAME[model]}${model === "custom_quote" ? "" : ` · ${rateLabel(model, price, currency)}`}`;
}

export function StepTransport({ catalog, plan, error, headingRef, onChange }: Props) {
  const travellers = travellersOf(plan);
  const sel = plan.vehicle;
  const chosen = sel ? catalog.vehicles.find((v) => v.id === sel.vehicleId) : undefined;

  return (
    <section>
      <StepHeading headingRef={headingRef} title="How would you like to travel?" description="Pick a vehicle with a driver for your trip, or skip it if you will arrange your own transport. Vehicles are confirmed by our team." />

      {catalog.vehicles.length === 0 ? (
        <p className="rounded-md bg-surface-alt px-4 py-3 text-sm text-muted">Vehicles are not listed online yet. Continue and our team will suggest transport options.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <ChoiceCard type="radio" name="vehicle" checked={!sel} onChange={() => onChange(null)}>
            <div className="flex min-h-28 flex-col justify-center p-5">
              <p className="font-semibold">I will arrange my own transport</p>
              <p className="mt-1 text-sm text-muted">Nothing is added to the estimate.</p>
            </div>
          </ChoiceCard>
          {catalog.vehicles.map((v) => {
            const models = vehicleModels(v);
            const first = models[0];
            const price = baseRate(v.rates.filter((r) => r.model === first));
            return (
              <ChoiceCard key={v.id} type="radio" name="vehicle" checked={sel?.vehicleId === v.id}
                onChange={() => onChange({ vehicleId: v.id, pricingModel: sel?.vehicleId === v.id ? sel.pricingModel : first, count: defaultVehicleCount(v, travellers) })}>
                <SmartImage src={v.imageUrl} alt="" className="h-32 w-full rounded-t-lg" />
                <div className="p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{titleCase(v.vehicleType)}</Badge>
                    {v.passengerCapacity < travellers && <Badge tone="warning">Seats {v.passengerCapacity}</Badge>}
                  </div>
                  <p className="mt-2 font-semibold leading-snug">{v.name}</p>
                  <p className="mt-1 text-sm text-muted">Seats {v.passengerCapacity}{v.luggageCapacity != null ? ` · ${plural(v.luggageCapacity, "bag")}` : ""}</p>
                  {v.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{v.description}</p>}
                  <p className="mt-3 text-sm font-medium">{rateLabel(first, price, catalog.currency)}</p>
                </div>
              </ChoiceCard>
            );
          })}
        </div>
      )}

      {chosen && sel && (
        <div className="mt-6 space-y-5 rounded-lg border border-border bg-surface-warm p-5">
          <h3 className="font-semibold">{chosen.name}: how should it be priced?</h3>
          {vehicleModels(chosen).length > 1 ? (
            <fieldset className="space-y-2">
              <legend className="sr-only">Pricing option</legend>
              {vehicleModels(chosen).map((m) => (
                <ChoiceCard key={m} type="radio" name="vehicle-model" checked={sel.pricingModel === m} onChange={() => onChange({ ...sel, pricingModel: m })}>
                  <span className="block px-4 py-3 text-sm font-medium">{modelLabel(chosen, m, catalog.currency)}</span>
                </ChoiceCard>
              ))}
            </fieldset>
          ) : (
            <p className="text-sm text-muted">{modelLabel(chosen, sel.pricingModel, catalog.currency)}</p>
          )}
          {(sel.pricingModel === "per_km" || sel.pricingModel === "custom_quote") && (
            <p className="rounded-md bg-warning-soft px-4 py-3 text-sm text-warning">
              {sel.pricingModel === "per_km" ? "This vehicle is charged per kilometre, so the total depends on your route. Our team will quote it, and it is not included in the estimate total." : "This vehicle is priced on request. Our team will send a quotation, and it is not included in the estimate total."}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Number of vehicles</p>
              <p className="text-sm text-muted" role="status">Carries {chosen.passengerCapacity * sel.count} of {plural(travellers, "traveller")}</p>
            </div>
            <Qty label="vehicles" value={sel.count} min={1} max={10} onChange={(count) => onChange({ ...sel, count })} />
          </div>
          <p className="text-xs text-muted">Rates change with the season; the estimate uses the rate for each day of your trip. Luggage space is shown per vehicle: please check it fits your group.</p>
        </div>
      )}
      <FieldError>{error}</FieldError>
    </section>
  );
}
