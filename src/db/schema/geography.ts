import { sql } from "drizzle-orm";
import {
  boolean, char, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, smallint, text, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { pk, sampleFlag, softDelete, timestamps } from "./_common";
import { currencies } from "./identity";

export const countries = pgTable("countries", {
  id: pk(),
  isoCode: char("iso_code", { length: 2 }).notNull().unique(),
  name: text("name").notNull(),
  defaultCurrency: char("default_currency", { length: 3 }).references(() => currencies.code),
  /** International countries stay hidden until a Super Admin enables them. */
  isInternational: boolean("is_international").notNull().default(false),
  isEnabled: boolean("is_enabled").notNull().default(false),
  ...timestamps,
});

export const regions = pgTable("regions", {
  id: pk(),
  countryId: uuid("country_id").notNull().references(() => countries.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  kind: text("kind").notNull().default("province"), // province | state | region | territory
  ...timestamps,
}, (t) => [uniqueIndex("regions_country_slug_uidx").on(t.countryId, t.slug)]);

export const cities = pgTable("cities", {
  id: pk(),
  regionId: uuid("region_id").notNull().references(() => regions.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  /** Cities that can be chosen as a departure city. */
  isDepartureCity: boolean("is_departure_city").notNull().default(false),
  ...timestamps,
}, (t) => [uniqueIndex("cities_region_slug_uidx").on(t.regionId, t.slug)]);

export const destinations = pgTable("destinations", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  countryId: uuid("country_id").notNull().references(() => countries.id, { onDelete: "restrict" }),
  regionId: uuid("region_id").references(() => regions.id, { onDelete: "restrict" }),
  cityId: uuid("city_id").references(() => cities.id, { onDelete: "restrict" }),
  summary: text("summary"),
  description: text("description"),
  coverImageUrl: text("cover_image_url"),
  attractions: jsonb("attractions").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  bestSeason: text("best_season"),
  travelInfo: text("travel_info"),
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  isPublished: boolean("is_published").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  index("destinations_published_idx").on(t.isPublished, t.sortOrder),
  index("destinations_country_idx").on(t.countryId),
]);

export const destinationImages = pgTable("destination_images", {
  id: pk(),
  destinationId: uuid("destination_id").notNull().references(() => destinations.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  altText: text("alt_text"),
  caption: text("caption"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (t) => [index("destination_images_dest_idx").on(t.destinationId, t.sortOrder)]);

export const destinationRelations = pgTable("destination_relations", {
  destinationId: uuid("destination_id").notNull().references(() => destinations.id, { onDelete: "cascade" }),
  relatedDestinationId: uuid("related_destination_id").notNull().references(() => destinations.id, { onDelete: "cascade" }),
  sortOrder: smallint("sort_order").notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.destinationId, t.relatedDestinationId] }),
  check("destination_relations_not_self", sql`${t.destinationId} <> ${t.relatedDestinationId}`),
]);

export const activities = pgTable("activities", {
  id: pk(),
  destinationId: uuid("destination_id").references(() => destinations.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  isAdventure: boolean("is_adventure").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...timestamps,
}, (t) => [index("activities_destination_idx").on(t.destinationId)]);
