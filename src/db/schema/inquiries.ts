import { sql } from "drizzle-orm";
import {
  check, date, index, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { currencyCode, moneyMinor, pk, timestamps } from "./_common";
import { hotels, roomTypes, services, vehicles } from "./catalog";
import { destinations } from "./geography";
import { adminUsers, currencies } from "./identity";
import { customers } from "./tours";

export const customTourInquiries = pgTable("custom_tour_inquiries", {
  id: pk(),
  reference: text("reference").notNull().unique(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("new_inquiry"),
  departureCity: text("departure_city").notNull(),
  departureDate: date("departure_date").notNull(),
  returnDate: date("return_date").notNull(),
  adults: smallint("adults").notNull(),
  children: smallint("children").notNull().default(0),
  specialRequirements: text("special_requirements"),
  currencyCode: currencyCode().notNull().references(() => currencies.code),
  estimatedTotalMinor: moneyMinor("estimated_total_minor"),
  idempotencyKey: text("idempotency_key").unique(),
  /** Hash of the customer's choices (not their contact details). Stops the same customer opening the same trip twice. */
  planFingerprint: text("plan_fingerprint"),
  source: text("source").notNull().default("website"),
  assignedTo: uuid("assigned_to").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps,
}, (t) => [
  check("cti_dates", sql`${t.returnDate} >= ${t.departureDate}`),
  check("cti_travelers", sql`${t.adults} > 0 and ${t.children} >= 0`),
  check("cti_status", sql`${t.status} in ('new_inquiry','pending_review','contacted','quotation_sent','confirmed','cancelled','completed')`),
  index("cti_status_idx").on(t.status, t.createdAt),
  index("cti_customer_idx").on(t.customerId),
  // One OPEN inquiry per customer per identical plan; the database enforces it even under parallel requests.
  uniqueIndex("cti_open_plan_uidx").on(t.customerId, t.planFingerprint)
    .where(sql`${t.planFingerprint} is not null and ${t.status} in ('new_inquiry','pending_review','contacted','quotation_sent')`),
]);

export const inquiryDestinations = pgTable("inquiry_destinations", {
  id: pk(),
  inquiryId: uuid("inquiry_id").notNull().references(() => customTourInquiries.id, { onDelete: "cascade" }),
  destinationId: uuid("destination_id").references(() => destinations.id, { onDelete: "set null" }),
  /** Name kept so the record stays readable if the destination is later removed. */
  destinationNameSnapshot: text("destination_name_snapshot").notNull(),
  position: smallint("position").notNull(),
  nights: smallint("nights"),
  ...timestamps,
}, (t) => [uniqueIndex("inquiry_destinations_pos_uidx").on(t.inquiryId, t.position)]);

export const inquirySelections = pgTable("inquiry_selections", {
  id: pk(),
  inquiryId: uuid("inquiry_id").notNull().references(() => customTourInquiries.id, { onDelete: "cascade" }),
  inquiryDestinationId: uuid("inquiry_destination_id").references(() => inquiryDestinations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  hotelId: uuid("hotel_id").references(() => hotels.id, { onDelete: "set null" }),
  roomTypeId: uuid("room_type_id").references(() => roomTypes.id, { onDelete: "set null" }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
  nameSnapshot: text("name_snapshot").notNull(),
  quantity: integer("quantity").notNull().default(1),
  units: integer("units").notNull().default(1), // nights, days, meals etc.
  unitPriceMinor: moneyMinor("unit_price_minor"),
  lineTotalMinor: moneyMinor("line_total_minor"),
  currencyCode: currencyCode().notNull().references(() => currencies.code),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  ...timestamps,
}, (t) => [
  check("is_kind", sql`${t.kind} in ('hotel_room','vehicle','service')`),
  check("is_quantity", sql`${t.quantity} > 0 and ${t.units} > 0`),
  index("is_inquiry_idx").on(t.inquiryId),
]);

/** Immutable record of what the customer was shown / what the server calculated. */
export const inquiryPriceSnapshots = pgTable("inquiry_price_snapshots", {
  id: pk(),
  inquiryId: uuid("inquiry_id").notNull().references(() => customTourInquiries.id, { onDelete: "cascade" }),
  engineVersion: text("engine_version").notNull(),
  currencyCode: currencyCode().notNull().references(() => currencies.code),
  breakdown: jsonb("breakdown").$type<Record<string, unknown>>().notNull(),
  grandTotalMinor: moneyMinor("grand_total_minor").notNull(),
  perPersonMinor: moneyMinor("per_person_minor"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ips_inquiry_idx").on(t.inquiryId, t.createdAt)]);

export const quotations = pgTable("quotations", {
  id: pk(),
  reference: text("reference").notNull().unique(),
  inquiryId: uuid("inquiry_id").notNull().references(() => customTourInquiries.id, { onDelete: "restrict" }),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  currencyCode: currencyCode().notNull().references(() => currencies.code),
  subtotalMinor: moneyMinor("subtotal_minor").notNull().default(0),
  discountMinor: moneyMinor("discount_minor").notNull().default(0),
  taxMinor: moneyMinor("tax_minor").notNull().default(0),
  totalMinor: moneyMinor("total_minor").notNull().default(0),
  notes: text("notes"),
  validUntil: date("valid_until"),
  pdfStoragePath: text("pdf_storage_path"),
  createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex("quotations_inquiry_version_uidx").on(t.inquiryId, t.version),
  check("quotations_status", sql`${t.status} in ('draft','sent','accepted','rejected','expired')`),
  check("quotations_amounts", sql`${t.subtotalMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.totalMinor} >= 0`),
]);

export const quotationLineItems = pgTable("quotation_line_items", {
  id: pk(),
  quotationId: uuid("quotation_id").notNull().references(() => quotations.id, { onDelete: "cascade" }),
  category: text("category").notNull().default("services"),
  description: text("description").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitPriceMinor: moneyMinor("unit_price_minor").notNull(),
  totalMinor: moneyMinor("total_minor").notNull(),
  /** Fees, discounts and taxes entered as a percentage (basis points). The amount is worked out by the pricing engine. */
  percentBp: integer("percent_bp"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (t) => [
  check("qli_quantity", sql`${t.quantity} > 0`),
  check("qli_category", sql`${t.category} in ('accommodation','transport','meals','services','fee','discount','tax')`),
  check("qli_percent", sql`${t.percentBp} is null or (${t.percentBp} between 1 and 10000 and ${t.category} in ('fee','discount','tax'))`),
  index("qli_quotation_idx").on(t.quotationId, t.sortOrder),
]);

export const internalNotes = pgTable("internal_notes", {
  id: pk(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  body: text("body").notNull(),
  authorId: uuid("author_id").references(() => adminUsers.id, { onDelete: "set null" }),
  ...timestamps,
}, (t) => [
  check("internal_notes_entity", sql`${t.entityType} in ('custom_inquiry','scheduled_booking','customer')`),
  index("internal_notes_entity_idx").on(t.entityType, t.entityId),
]);
