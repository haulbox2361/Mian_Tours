import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import {
  cities, destinations, hotelImages, hotels, roomRates, roomTypes, seasons, serviceRates, services, vehicleRates, vehicles,
} from "@/db/schema";
import { PRICING_MODELS, VEHICLE_TYPE_ORDER, type CatRate, type CatVehicleRate, type PlannerCatalog, type PricingModel } from "@/lib/planner";
import { getSiteSettings, showSampleData } from "@/server/public/settings";
import { cityAllowed, destinationAllowed, showInternational } from "@/server/public/visibility";

const MAX_IMAGES_PER_HOTEL = 4;

function group<T, K>(rows: T[], key: (r: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r); else m.set(k, [r]);
  }
  return m;
}

/**
 * Everything the planner may offer, loaded with the SAME visibility rules as the public site:
 * published / active / not deleted, sample records only while the "show sample data" flag is on,
 * vehicles and rooms only while the admin has them marked available.
 *
 * Currencies are never mixed: only rates in the company's default currency are loaded. A room or service without a
 * base rate in that currency is not offered (it could not be priced), and a vehicle without a usable rate is offered
 * as "price on request".
 */
export async function loadPlannerCatalog(): Promise<PlannerCatalog> {
  const [{ defaultCurrency }, show, intl] = await Promise.all([getSiteSettings(), showSampleData(), showInternational()]);
  const currency = defaultCurrency;

  const [destRows, cityRows, seasonRows] = await Promise.all([
    db.select().from(destinations)
      .where(and(destinationAllowed(intl), isNull(destinations.deletedAt), eq(destinations.isPublished, true), show ? undefined : eq(destinations.isSample, false)))
      .orderBy(asc(destinations.sortOrder), asc(destinations.name)),
    db.select({ id: cities.id, name: cities.name }).from(cities).where(and(eq(cities.isDepartureCity, true), cityAllowed(intl))).orderBy(asc(cities.name)),
    db.select().from(seasons).where(and(eq(seasons.isActive, true), show ? undefined : eq(seasons.isSample, false))),
  ]);
  const destIds = destRows.map((d) => d.id);

  const [hotelRows, vehicleRows, serviceRows] = await Promise.all([
    destIds.length === 0 ? [] : db.select().from(hotels)
      .where(and(inArray(hotels.destinationId, destIds), eq(hotels.isActive, true), isNull(hotels.deletedAt), show ? undefined : eq(hotels.isSample, false)))
      .orderBy(asc(hotels.sortOrder), asc(hotels.name)),
    db.select().from(vehicles)
      .where(and(eq(vehicles.isActive, true), eq(vehicles.isAvailable, true), isNull(vehicles.deletedAt), show ? undefined : eq(vehicles.isSample, false)))
      .orderBy(asc(vehicles.sortOrder), asc(vehicles.name)),
    db.select().from(services)
      .where(and(eq(services.isActive, true), isNull(services.deletedAt), show ? undefined : eq(services.isSample, false)))
      .orderBy(asc(services.sortOrder), asc(services.name)),
  ]);

  const hotelIds = hotelRows.map((h) => h.id);
  const [imageRows, roomRows] = await Promise.all([
    hotelIds.length === 0 ? [] : db.select().from(hotelImages).where(inArray(hotelImages.hotelId, hotelIds)).orderBy(asc(hotelImages.sortOrder)),
    hotelIds.length === 0 ? [] : db.select().from(roomTypes)
      .where(and(inArray(roomTypes.hotelId, hotelIds), eq(roomTypes.isAvailable, true), isNull(roomTypes.deletedAt), show ? undefined : eq(roomTypes.isSample, false)))
      .orderBy(asc(roomTypes.sortOrder), asc(roomTypes.name)),
  ]);
  const roomIds = roomRows.map((r) => r.id);
  const vehicleIds = vehicleRows.map((v) => v.id);
  const serviceIds = serviceRows.map((s) => s.id);

  const [roomRateRows, vehicleRateRows, serviceRateRows] = await Promise.all([
    roomIds.length === 0 ? [] : db.select().from(roomRates).where(and(inArray(roomRates.roomTypeId, roomIds), eq(roomRates.currencyCode, currency))),
    vehicleIds.length === 0 ? [] : db.select().from(vehicleRates)
      // Route- or destination-specific rates are quoted by staff, so only general rates are used for the estimate.
      .where(and(inArray(vehicleRates.vehicleId, vehicleIds), eq(vehicleRates.currencyCode, currency), isNull(vehicleRates.destinationId), isNull(vehicleRates.routeLabel))),
    serviceIds.length === 0 ? [] : db.select().from(serviceRates).where(and(inArray(serviceRates.serviceId, serviceIds), eq(serviceRates.currencyCode, currency))),
  ]);

  const imagesByHotel = group(imageRows, (r) => r.hotelId);
  const roomsByHotel = group(roomRows, (r) => r.hotelId);
  const ratesByRoom = group(roomRateRows, (r) => r.roomTypeId);
  const ratesByVehicle = group(vehicleRateRows, (r) => r.vehicleId);
  const ratesByService = group(serviceRateRows, (r) => r.serviceId);
  const toRates = (rows: { seasonId: string | null; priceMinor: number }[] | undefined): CatRate[] => (rows ?? []).map((r) => ({ seasonId: r.seasonId, priceMinor: r.priceMinor }));
  const hasBase = (rates: CatRate[]) => rates.some((r) => r.seasonId === null);

  const catHotels = hotelRows.flatMap((h) => {
    const rooms = (roomsByHotel.get(h.id) ?? [])
      .map((r) => ({
        id: r.id, name: r.name, description: r.description, maxOccupancy: r.maxOccupancy, bedConfiguration: r.bedConfiguration, imageUrl: r.imageUrl,
        rates: toRates(ratesByRoom.get(r.id)),
      }))
      .filter((r) => hasBase(r.rates));
    if (rooms.length === 0) return [];
    const gallery = (imagesByHotel.get(h.id) ?? []).map((i) => i.url).slice(0, MAX_IMAGES_PER_HOTEL);
    return [{
      id: h.id, name: h.name, destinationId: h.destinationId, category: h.category, starRating: h.starRating, description: h.description,
      amenities: h.amenities ?? [], coverImageUrl: h.coverImageUrl ?? gallery[0] ?? null, images: gallery, rooms,
    }];
  });

  const catVehicles = vehicleRows.map((v) => {
    const grouped = ratesByVehicle.get(v.id) ?? [];
    // A pricing option is usable only if it has a base rate (so every date of the trip can be priced) or needs a quote anyway.
    const usable: CatVehicleRate[] = [];
    for (const model of PRICING_MODELS) {
      const ofModel = grouped.filter((r) => r.pricingModel === model);
      if (model === "custom_quote") { if (ofModel.length) usable.push({ model, seasonId: null, priceMinor: null }); continue; }
      if (!ofModel.some((r) => r.seasonId === null && r.priceMinor !== null)) continue;
      for (const r of ofModel) if (r.priceMinor !== null) usable.push({ model: model as PricingModel, seasonId: r.seasonId, priceMinor: r.priceMinor });
    }
    if (usable.length === 0) usable.push({ model: "custom_quote", seasonId: null, priceMinor: null });
    return {
      id: v.id, name: v.name, vehicleType: v.vehicleType, description: v.description, passengerCapacity: v.passengerCapacity,
      luggageCapacity: v.luggageCapacity, imageUrl: v.imageUrl, rates: usable,
    };
  }).sort((a, b) => VEHICLE_TYPE_ORDER.indexOf(a.vehicleType) - VEHICLE_TYPE_ORDER.indexOf(b.vehicleType));

  const catServices = serviceRows
    .map((s) => ({
      id: s.id, name: s.name, category: s.category, description: s.description, pricingUnit: s.pricingUnit,
      destinationId: s.destinationId, rates: toRates(ratesByService.get(s.id)),
    }))
    .filter((s) => hasBase(s.rates))
    // A destination-specific service is only offered if that destination is itself offered.
    .filter((s) => s.destinationId === null || destIds.includes(s.destinationId));

  return {
    currency,
    cities: cityRows,
    destinations: destRows.map((d) => ({
      id: d.id, slug: d.slug, name: d.name, summary: d.summary, coverImageUrl: d.coverImageUrl, attractions: d.attractions ?? [],
    })),
    hotels: catHotels,
    vehicles: catVehicles,
    services: catServices,
    seasons: seasonRows.map((s) => ({ id: s.id, name: s.name, startDate: s.startDate, endDate: s.endDate, priority: s.priority })),
  };
}
