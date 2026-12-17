import { sql } from "drizzle-orm";
import {
  boolean, check, index, inet, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { pk, sampleFlag, timestamps } from "./_common";
import { adminUsers } from "./identity";

export const testimonials = pgTable("testimonials", {
  id: pk(),
  customerName: text("customer_name").notNull(),
  location: text("location"),
  tourName: text("tour_name"),
  body: text("body").notNull(),
  rating: smallint("rating").notNull().default(5),
  avatarUrl: text("avatar_url"),
  isPublished: boolean("is_published").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...timestamps,
}, (t) => [check("testimonials_rating", sql`${t.rating} between 1 and 5`)]);

export const faqs = pgTable("faqs", {
  id: pk(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: text("category").notNull().default("general"),
  isPublished: boolean("is_published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...sampleFlag,
  ...timestamps,
});

/** Keyed content blocks: why_choose_us, how_it_works, privacy_policy, terms, cancellation_policy ... */
export const websiteContent = pgTable("website_content", {
  key: text("key").primaryKey(),
  title: text("title"),
  body: text("body"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  isPublished: boolean("is_published").notNull().default(false),
  ...sampleFlag,
  ...timestamps,
});

export const notifications = pgTable("notifications", {
  id: pk(),
  channel: text("channel").notNull(),
  recipient: text("recipient"),
  templateKey: text("template_key").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("pending"),
  relatedEntityType: text("related_entity_type"),
  relatedEntityId: uuid("related_entity_id"),
  error: text("error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  /** Delivery attempts so far, and when the next one is due (outbox retry with back-off). */
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
}, (t) => [
  check("notifications_attempts", sql`${t.attempts} >= 0`),
  /** One message per event, template and recipient: queuing the same event twice can never send twice. */
  uniqueIndex("notifications_event_uidx").on(t.channel, t.templateKey, t.relatedEntityType, t.relatedEntityId, sql`lower(${t.recipient})`)
    .where(sql`${t.relatedEntityId} is not null and ${t.recipient} is not null`),
  index("notifications_due_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
  check("notifications_channel", sql`${t.channel} in ('email','whatsapp','in_app')`),
  check("notifications_status", sql`${t.status} in ('pending','sent','failed','skipped')`),
  index("notifications_status_idx").on(t.status, t.createdAt),
]);

export const auditLogs = pgTable("audit_logs", {
  id: pk(),
  actorId: uuid("actor_id").references(() => adminUsers.id, { onDelete: "set null" }),
  /** Kept as text so the log survives deletion of the user. */
  actorLabel: text("actor_label"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  summary: text("summary"),
  changes: jsonb("changes").$type<Record<string, unknown>>(),
  ipAddress: inet("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("audit_logs_created_idx").on(t.createdAt),
  index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  index("audit_logs_actor_idx").on(t.actorId),
]);
