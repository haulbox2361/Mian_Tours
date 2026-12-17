import { sql } from "drizzle-orm";
import {
  boolean, check, date, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { currencyCode, moneyMinor, pk, sampleFlag, softDelete, timestamps } from "./_common";
import { cities, destinations } from "./geography";
import { adminUsers, currencies } from "./identity";

export const customers = pgTable("customers", {
  id: pk(),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull(),
  /** Digits only, international format; used to de-duplicate customers. */
  phoneNormalized: text("phone_normalized").notNull(),
  whatsappNumber: text("whatsapp_number"),
  email: text("email"),
  ...timestamps,
}, (t) => [uniqueIndex("customers_phone_uidx").on(t.phoneNormalized), index("customers_email_idx").on(sql`lower(${t.email})`)]);

export const tourPackages = pgTable("tour_packages", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary"),
  description: text("description"),
  durationDays: smallint("duration_days").notNull(),
  durationNights: smallint("duration_nights").notNull(),
  /** Optional "from" price per person, managed in the admin. NULL = price on request. */
  startingPriceMinor: moneyMinor("starting_price_minor"),
  currencyCode: currencyCode().notNull().default("PKR").references(() => currencies.code),
  included: jsonb("included").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  excluded: jsonb("excluded").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  coverImageUrl: text("cover_image_url"),
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  isPublished: boolean("is_published").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("tour_packages_duration", sql`${t.durationDays} > 0 and ${t.durationNights} >= 0`),
  check("tour_packages_price", sql`${t.startingPriceMinor} is null or ${t.startingPriceMinor} >= 0`),
]);

export const tourPackageDestinations = pgTable("tour_package_destinations", {
  packageId: uuid("package_id").notNull().references(() => tourPackages.id, { onDelete: "cascade" }),
  destinationId: uuid("destination_id").notNull().references(() => destinations.id, { onDelete: "restrict" }),
  position: smallint("position").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.packageId, t.destinationId] })]);

export const packageItineraryDays = pgTable("package_itinerary_days", {
  id: pk(),
  packageId: uuid("package_id").notNull().references(() => tourPackages.id, { onDelete: "cascade" }),
  dayNumber: smallint("day_number").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  destinationId: uuid("destination_id").references(() => destinations.id, { onDelete: "set null" }),
  ...timestamps,
}, (t) => [
  uniqueIndex("package_itinerary_day_uidx").on(t.packageId, t.dayNumber),
  check("package_itinerary_day_positive", sql`${t.dayNumber} > 0`),
]);

export const scheduledTours = pgTable("scheduled_tours", {
  id: pk(),
  slug: text("slug").notNull().unique(),
  packageId: uuid("package_id").references(() => tourPackages.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  summary: text("summary"),
  description: text("description"),
  destinationId: uuid("destination_id").notNull().references(() => destinations.id, { onDelete: "restrict" }),
  departureCityId: uuid("departure_city_id").notNull().references(() => cities.id, { onDelete: "restrict" }),
  departureDate: date("departure_date").notNull(),
  returnDate: date("return_date").notNull(),
  durationDays: smallint("duration_days").notNull(),
  tourType: text("tour_type").notNull().default("group"),
  pricePerPersonMinor: moneyMinor("price_per_person_minor").notNull(),
  currencyCode: currencyCode().notNull().default("PKR").references(() => currencies.code),
  totalSeats: integer("total_seats").notNull(),
  /** Stored status. "Almost Full" / "Fully Booked" are derived from confirmed seats at read time (Part 05). */
  status: text("status").notNull().default("draft"),
  meetingPoint: text("meeting_point"),
  transportationSummary: text("transportation_summary"),
  accommodationSummary: text("accommodation_summary"),
  included: jsonb("included").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  excluded: jsonb("excluded").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  bookingTerms: text("booking_terms"),
  cancellationPolicy: text("cancellation_policy"),
  coverImageUrl: text("cover_image_url"),
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  isPublished: boolean("is_published").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  ...sampleFlag,
  ...softDelete,
  ...timestamps,
}, (t) => [
  check("scheduled_tours_dates", sql`${t.returnDate} >= ${t.departureDate}`),
  check("scheduled_tours_seats", sql`${t.totalSeats} > 0`),
  check("scheduled_tours_price", sql`${t.pricePerPersonMinor} >= 0`),
  check("scheduled_tours_status", sql`${t.status} in ('draft','booking_open','almost_full','fully_booked','departure_confirmed','cancelled','completed')`),
  check("scheduled_tours_type", sql`${t.tourType} in ('group','family','adventure','honeymoon','corporate','religious','other')`),
  index("scheduled_tours_listing_idx").on(t.isPublished, t.status, t.departureDate),
  index("scheduled_tours_destination_idx").on(t.destinationId),
]);

export const scheduledTourItineraryDays = pgTable("scheduled_tour_itinerary_days", {
  id: pk(),
  scheduledTourId: uuid("scheduled_tour_id").notNull().references(() => scheduledTours.id, { onDelete: "cascade" }),
  dayNumber: smallint("day_number").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  ...timestamps,
}, (t) => [uniqueIndex("scheduled_itinerary_day_uidx").on(t.scheduledTourId, t.dayNumber)]);

export const scheduledTourImages = pgTable("scheduled_tour_images", {
  id: pk(),
  scheduledTourId: uuid("scheduled_tour_id").notNull().references(() => scheduledTours.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  altText: text("alt_text"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (t) => [index("scheduled_tour_images_idx").on(t.scheduledTourId, t.sortOrder)]);

export const scheduledTourBookings = pgTable("scheduled_tour_bookings", {
  id: pk(),
  reference: text("reference").notNull().unique(),
  scheduledTourId: uuid("scheduled_tour_id").notNull().references(() => scheduledTours.id, { onDelete: "restrict" }),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  seats: integer("seats").notNull(),
  adults: integer("adults").notNull(),
  children: integer("children").notNull().default(0),
  status: text("status").notNull().default("pending"),
  specialRequirements: text("special_requirements"),
  /** Frozen copy of tour title, dates, unit price and total at submission time. */
  priceSnapshot: jsonb("price_snapshot").$type<Record<string, unknown>>().notNull(),
  totalMinor: moneyMinor("total_minor").notNull(),
  currencyCode: currencyCode().notNull().references(() => currencies.code),
  idempotencyKey: text("idempotency_key").unique(),
  assignedTo: uuid("assigned_to").references(() => adminUsers.id, { onDelete: "set null" }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  check("stb_seats", sql`${t.seats} > 0 and ${t.seats} = ${t.adults} + ${t.children}`),
  check("stb_status", sql`${t.status} in ('pending','contacted','confirmed','cancelled','completed')`),
  check("stb_total", sql`${t.totalMinor} >= 0`),
  index("stb_tour_status_idx").on(t.scheduledTourId, t.status),
  index("stb_customer_idx").on(t.customerId),
  index("stb_created_idx").on(t.createdAt),
]);
