"use client";

import { useState } from "react";
import { SmartImage } from "@/components/site/smart-image";
import { Badge } from "@/components/ui";
import { formatDate, formatMoney, plural } from "@/lib/format";
import {
  HOTEL_CATEGORY_LABEL, addDays, baseRate, defaultRooms, hotelFromPrice, travellersOf,
  type CatHotel, type PlannerCatalog, type TripPlan,
} from "@/lib/planner";
import { ChoiceCard, FieldError, Notice, Qty, StepHeading } from "./bits";

type Stay = TripPlan["stays"][number];
type Props = {
  catalog: PlannerCatalog; plan: TripPlan; errors: Record<string, string>; headingRef: React.Ref<HTMLHeadingElement>;
  onChange: (stays: Stay[]) => void;
};

export function StepStay({ catalog, plan, errors, headingRef, onChange }: Props) {
  const [category, setCategory] = useState("all");
  const travellers = travellersOf(plan);
  const money = (n: number) => formatMoney(n, catalog.currency);

  const stops = plan.stops.map((s, i) => {
    const before = plan.stops.slice(0, i).reduce((n, x) => n + x.nights, 0);
    return { ...s, name: catalog.destinations.find((d) => d.id === s.destinationId)?.name ?? "Destination", from: addDays(plan.departureDate, before), to: addDays(plan.departureDate, before + s.nights) };
  });
  const staying = stops.filter((s) => s.nights > 0);
  const categories = [...new Set(catalog.hotels.filter((h) => plan.stops.some((s) => s.destinationId === h.destinationId)).map((h) => h.category))];

  const setStay = (destinationId: string, stay: Stay | null) => {
    const others = plan.stays.filter((s) => s.destinationId !== destinationId);
    onChange(stay ? [...others, stay] : others);
  };
  const setRoomQty = (stay: Stay, roomTypeId: string, quantity: number) => {
    const rooms = stay.rooms.filter((r) => r.roomTypeId !== roomTypeId);
    if (quantity > 0) rooms.push({ roomTypeId, quantity });
    // Keep the catalog's room order so the summary does not jump around.
    const hotel = catalog.hotels.find((h) => h.id === stay.hotelId);
    rooms.sort((a, b) => (hotel?.rooms.findIndex((r) => r.id === a.roomTypeId) ?? 0) - (hotel?.rooms.findIndex((r) => r.id === b.roomTypeId) ?? 0));
    setStay(stay.destinationId, rooms.length ? { ...stay, rooms } : null);
  };

  return (
    <section>
      <StepHeading headingRef={headingRef} title="Where would you like to stay?" description="Choose a hotel for each destination, or skip any you will arrange yourself. Accommodation you skip is left out of the estimate." />

      {staying.length === 0 ? (
        <Notice>You have no overnight stays planned, so there is nothing to choose here. You can continue.</Notice>
      ) : (
        <>
          {categories.length > 1 && (
            <div role="group" aria-label="Filter by type of stay" className="mb-6 flex flex-wrap gap-2">
              {["all", ...categories].map((c) => (
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
                  className={`h-9 rounded-full border px-4 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${category === c ? "border-brand bg-brand text-on-brand" : "border-control-border bg-surface hover:bg-surface-alt"}`}>
                  {c === "all" ? "All" : HOTEL_CATEGORY_LABEL[c] ?? c}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-12">
            {staying.map((stop) => {
              const stay = plan.stays.find((s) => s.destinationId === stop.destinationId);
              const hotels = catalog.hotels.filter((h) => h.destinationId === stop.destinationId && (category === "all" || h.category === category));
              const allHotels = catalog.hotels.filter((h) => h.destinationId === stop.destinationId);
              const chosen = stay ? catalog.hotels.find((h) => h.id === stay.hotelId) : undefined;
              const capacity = chosen && stay ? stay.rooms.reduce((n, r) => n + (chosen.rooms.find((x) => x.id === r.roomTypeId)?.maxOccupancy ?? 0) * r.quantity, 0) : 0;
              const radio = `stay-${stop.destinationId}`;
              return (
                <fieldset key={stop.destinationId} className="min-w-0">
                  <legend className="mb-1 text-h3 font-semibold">{stop.name}</legend>
                  <p className="mb-4 text-sm text-muted">{plural(stop.nights, "night")} · {formatDate(stop.from, { day: "numeric", month: "short" })} – {formatDate(stop.to, { day: "numeric", month: "short" })}</p>

                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <ChoiceCard type="radio" name={radio} checked={!stay} onChange={() => setStay(stop.destinationId, null)}>
                      <div className="flex h-full min-h-28 flex-col justify-center p-5">
                        <p className="font-semibold">I will arrange my own stay</p>
                        <p className="mt-1 text-sm text-muted">Nothing is added to the estimate for {stop.name}.</p>
                      </div>
                    </ChoiceCard>
                    {hotels.map((h) => (
                      <ChoiceCard key={h.id} type="radio" name={radio} checked={stay?.hotelId === h.id} onChange={() => setStay(stop.destinationId, { destinationId: stop.destinationId, hotelId: h.id, rooms: defaultRooms(h, travellers) })}>
                        <HotelCardBody hotel={h} money={money} />
                      </ChoiceCard>
                    ))}
                  </div>
                  {allHotels.length === 0 && <p className="mt-3 text-sm text-muted">We do not have hotels listed in {stop.name} yet. Continue, and our team can suggest places to stay.</p>}
                  {allHotels.length > 0 && hotels.length === 0 && <p className="mt-3 text-sm text-muted">No {HOTEL_CATEGORY_LABEL[category]?.toLowerCase() ?? category} options in {stop.name}. Try another type.</p>}

                  {chosen && stay && (
                    <div className="mt-5 rounded-lg border border-border bg-surface-warm p-5">
                      <h4 className="font-semibold">Rooms at {chosen.name}</h4>
                      {chosen.images.length > 1 && (
                        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label={`Photos of ${chosen.name}`}>
                          {chosen.images.map((src) => <li key={src} className="shrink-0"><SmartImage src={src} alt={`${chosen.name}`} className="h-20 w-32 rounded-md" /></li>)}
                        </ul>
                      )}
                      <ul className="mt-3 divide-y divide-border">
                        {chosen.rooms.map((room) => {
                          const qty = stay.rooms.find((r) => r.roomTypeId === room.id)?.quantity ?? 0;
                          const price = baseRate(room.rates);
                          return (
                            <li key={room.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                              <div className="flex min-w-0 items-center gap-3">
                                {room.imageUrl && <SmartImage src={room.imageUrl} alt="" className="size-14 shrink-0 rounded-md" />}
                                <div className="min-w-0">
                                  <p className="font-medium">{room.name}</p>
                                  <p className="text-sm text-muted">Sleeps {room.maxOccupancy}{room.bedConfiguration ? ` · ${room.bedConfiguration}` : ""}{price !== null ? ` · ${money(price)} / night` : ""}</p>
                                  {room.description && <p className="text-xs text-muted">{room.description}</p>}
                                </div>
                              </div>
                              <Qty label={`${room.name} rooms`} value={qty} min={0} max={10} onChange={(n) => setRoomQty(stay, room.id, n)} />
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-3 text-sm" role="status">Your rooms sleep <strong>{capacity}</strong> of {plural(travellers, "traveller")}.</p>
                      <p className="mt-1 text-xs text-muted">Nightly rates change with the season. The estimate uses the rate for each night of your trip. Availability is confirmed by our team.</p>
                    </div>
                  )}
                  <FieldError>{errors[`stays.${stop.destinationId}`]}</FieldError>
                </fieldset>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function HotelCardBody({ hotel, money }: { hotel: CatHotel; money: (n: number) => string }) {
  const from = hotelFromPrice(hotel);
  return (
    <div>
      <SmartImage src={hotel.coverImageUrl} alt="" className="h-32 w-full rounded-t-lg" />
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{HOTEL_CATEGORY_LABEL[hotel.category] ?? hotel.category}</Badge>
          {hotel.starRating ? <span className="text-xs text-muted" aria-label={`${hotel.starRating} stars`}>{"★".repeat(hotel.starRating)}</span> : null}
        </div>
        <p className="mt-2 font-semibold leading-snug">{hotel.name}</p>
        {hotel.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{hotel.description}</p>}
        {hotel.amenities.length > 0 && <p className="mt-2 line-clamp-1 text-xs text-muted">{hotel.amenities.slice(0, 3).join(" · ")}</p>}
        {from !== null && <p className="mt-3 text-sm">from <strong>{money(from)}</strong> / night</p>}
      </div>
    </div>
  );
}
