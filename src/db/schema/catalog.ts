import { sql } from "drizzle-orm";
import {
  boolean, check, date, index, integer, jsonb, pgTable, smallint, text, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { currencyCode, moneyMinor, pk, sampleFlag, softDelete, timestamps } from "./_common";
import { destinations } from "./geography";
import { currencies } from "./identity";

export const seasons = pgTable("seasons", {
  id: pk(),
  name: text("name").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  /** When seasons overlap, the highest priority wins. */
  priority: smallint("priority").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  ...sampleFlag,
  ...timestamps,
}, (t) => [
  check("seasons_dates", sql`${t.endDate} >= ${t.startDate}`),
  index("seasons_range_idx").on(t.startDate, t.endDate),
]);

export const hotels = pgTable("hotels", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  destinationId: uuid("destination_id").notNull().references(() => destinations.id, { onDelete: "restrict" }),
  category: text("category").notNull().default("standard"),
  description: text("description"),
  address: text("address"),
  starRating: smallint("star_rating"),
  amenities: jsonb("amenities").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  coverImageUrl: text("cover_image_url"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("hotels_category", sql`${t.category} in ('luxury','resort','standard','guest_house','budget')`),
  check("hotels_stars", sql`${t.starRating} is null or ${t.starRating} between 1 and 5`),
  index("hotels_destination_idx").on(t.destinationId, t.isActive),
]);

export const hotelImages = pgTable("hotel_images", {
  id: pk(),
  hotelId: uuid("hotel_id").notNull().references(() => hotels.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  altText: text("alt_text"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (t) => [index("hotel_images_hotel_idx").on(t.hotelId, t.sortOrder)]);

export const roomTypes = pgTable("room_types", {
  id: pk(),
  hotelId: uuid("hotel_id").notNull().references(() => hotels.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  maxOccupancy: smallint("max_occupancy").notNull(),
  bedConfiguration: text("bed_configuration"),
  imageUrl: text("image_url"),
  /** Admin-controlled switch. There is no automatic room inventory, so no fake availability is shown. */
  isAvailable: boolean("is_available").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("room_types_occupancy", sql`${t.maxOccupancy} > 0`),
  index("room_types_hotel_idx").on(t.hotelId),
]);

/** Nightly room price. season_id NULL = base rate. */
export const roomRates = pgTable("room_rates", {
  id: pk(),
  roomTypeId: uuid("room_type_id").notNull().references(() => roomTypes.id, { onDelete: "cascade" }),
  seasonId: uuid("season_id").references(() => seasons.id, { onDelete: "cascade" }),
  priceMinor: moneyMinor("price_minor").notNull(),
  currencyCode: currencyCode().notNull().default("PKR").references(() => currencies.code),
  ...timestamps,
}, (t) => [
  check("room_rates_price", sql`${t.priceMinor} >= 0`),
  uniqueIndex("room_rates_unique_idx").on(
    t.roomTypeId,
    sql`coalesce(${t.seasonId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    t.currencyCode,
  ),
]);

export const vehicles = pgTable("vehicles", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  vehicleType: text("vehicle_type").notNull(),
  description: text("description"),
  passengerCapacity: smallint("passenger_capacity").notNull(),
  luggageCapacity: smallint("luggage_capacity"),
  imageUrl: text("image_url"),
  isAvailable: boolean("is_available").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("vehicles_type", sql`${t.vehicleType} in ('sedan','suv','prado','land_cruiser','hiace','coaster','grand_cabin','jeep_4x4','other')`),
  check("vehicles_capacity", sql`${t.passengerCapacity} > 0`),
]);

export const vehicleRates = pgTable("vehicle_rates", {
  id: pk(),
  vehicleId: uuid("vehicle_id").notNull().references(() => vehicles.id, { onDelete: "cascade" }),
  pricingModel: text("pricing_model").notNull(),
  /** NULL only for custom_quote. */
  priceMinor: moneyMinor("price_minor"),
  currencyCode: currencyCode().notNull().default("PKR").references(() => currencies.code),
  seasonId: uuid("season_id").references(() => seasons.id, { onDelete: "cascade" }),
  /** Optional route or area label, e.g. "Islamabad to Hunza". */
  routeLabel: text("route_label"),
  destinationId: uuid("destination_id").references(() => destinations.id, { onDelete: "set null" }),
  notes: text("notes"),
  ...timestamps,
}, (t) => [
  check("vehicle_rates_model", sql`${t.pricingModel} in ('per_day','per_trip','per_km','custom_quote')`),
  check("vehicle_rates_price", sql`(${t.pricingModel} = 'custom_quote' and ${t.priceMinor} is null) or (${t.pricingModel} <> 'custom_quote' and ${t.priceMinor} is not null and ${t.priceMinor} >= 0)`),
  index("vehicle_rates_vehicle_idx").on(t.vehicleId),
]);

export const services = pgTable("services", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  pricingUnit: text("pricing_unit").notNull().default("per_person"),
  destinationId: uuid("destination_id").references(() => destinations.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("services_category", sql`${t.category} in ('breakfast','lunch','dinner','guide','sightseeing','adventure','airport_transfer','bonfire','other')`),
  check("services_unit", sql`${t.pricingUnit} in ('per_person','per_day','per_trip','per_unit')`),
]);

export const serviceRates = pgTable("service_rates", {
  id: pk(),
  serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
  seasonId: uuid("season_id").references(() => seasons.id, { onDelete: "cascade" }),
  priceMinor: moneyMinor("price_minor").notNull(),
  currencyCode: currencyCode().notNull().default("PKR").references(() => currencies.code),
  ...timestamps,
}, (t) => [
  check("service_rates_price", sql`${t.priceMinor} >= 0`),
  uniqueIndex("service_rates_unique_idx").on(
    t.serviceId,
    sql`coalesce(${t.seasonId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    t.currencyCode,
  ),
]);
