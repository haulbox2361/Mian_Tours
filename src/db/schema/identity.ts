import { sql } from "drizzle-orm";
import {
  boolean, char, check, index, inet, integer, jsonb, numeric, pgTable, primaryKey,
  smallint, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { pk, timestamps } from "./_common";

export const currencies = pgTable("currencies", {
  code: char("code", { length: 3 }).primaryKey(),
  name: text("name").notNull(),
  symbol: text("symbol").notNull(),
  decimalPlaces: smallint("decimal_places").notNull().default(2),
  /** Only active currencies are selectable. Launch: PKR only. */
  isActive: boolean("is_active").notNull().default(false),
  ...timestamps,
}, (t) => [check("currencies_code_upper", sql`${t.code} = upper(${t.code})`)]);

export const exchangeRates = pgTable("exchange_rates", {
  id: pk(),
  baseCurrency: char("base_currency", { length: 3 }).notNull().references(() => currencies.code),
  quoteCurrency: char("quote_currency", { length: 3 }).notNull().references(() => currencies.code),
  rate: numeric("rate", { precision: 18, scale: 8 }).notNull(),
  effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull().defaultNow(),
  source: text("source"),
  ...timestamps,
}, (t) => [
  check("exchange_rates_positive", sql`${t.rate} > 0`),
  check("exchange_rates_distinct", sql`${t.baseCurrency} <> ${t.quoteCurrency}`),
  index("exchange_rates_pair_idx").on(t.baseCurrency, t.quoteCurrency, t.effectiveAt),
]);

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  description: text("description"),
  ...timestamps,
});

export const adminRoles = pgTable("admin_roles", {
  id: pk(),
  key: text("key").notNull().unique(), // super_admin | manager | booking_staff
  name: text("name").notNull(),
  description: text("description"),
  permissions: jsonb("permissions").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  ...timestamps,
});

export const adminUsers = pgTable("admin_users", {
  id: pk(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  roleId: uuid("role_id").notNull().references(() => adminRoles.id, { onDelete: "restrict" }),
  isActive: boolean("is_active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex("admin_users_email_uidx").on(sql`lower(${t.email})`),
  index("admin_users_role_idx").on(t.roleId),
]);

export const adminSessions = pgTable("admin_sessions", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
  /** SHA-256 of the session token; the raw token only lives in the cookie. */
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: inet("ip_address"),
  userAgent: text("user_agent"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("admin_sessions_user_idx").on(t.userId), index("admin_sessions_expires_idx").on(t.expiresAt)]);

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: pk(),
  userId: uuid("user_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("password_reset_user_idx").on(t.userId)]);

/** Fixed-window counters for login / public form rate limiting. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
  ...timestamps,
}, (t) => [primaryKey({ columns: [t.key, t.windowStart] })]);

/** Single-row table (id is always 1). Contact fields are nullable on purpose: nothing is invented. */
export const companySettings = pgTable("company_settings", {
  id: smallint("id").primaryKey().default(1),
  companyName: text("company_name").notNull().default("Mian Tours & Travels"),
  tagline: text("tagline"),
  businessDescription: text("business_description"),
  aboutUs: text("about_us"),
  logoUrl: text("logo_url"),
  faviconUrl: text("favicon_url"),
  primaryPhone: text("primary_phone"),
  secondaryPhone: text("secondary_phone"),
  whatsappNumber: text("whatsapp_number"),
  businessEmail: text("business_email"),
  officeAddress: text("office_address"),
  city: text("city"),
  country: text("country"),
  googleMapsUrl: text("google_maps_url"),
  workingHours: text("working_hours"),
  mainColor: text("main_color"),
  secondaryColor: text("secondary_color"),
  homepageHeadline: text("homepage_headline").default("Discover Pakistan, Your Way."),
  homepageDescription: text("homepage_description").default(
    "Explore breathtaking destinations, choose your perfect stay, and create unforgettable journeys with Mian Tours & Travels.",
  ),
  heroImageUrl: text("hero_image_url"),
  footerText: text("footer_text"),
  facebookUrl: text("facebook_url"),
  instagramUrl: text("instagram_url"),
  tiktokUrl: text("tiktok_url"),
  youtubeUrl: text("youtube_url"),
  defaultCurrency: char("default_currency", { length: 3 }).notNull().default("PKR").references(() => currencies.code),
  /** Seat fill ratio (percent) at which a tour is shown as "Almost Full". */
  almostFullThresholdPercent: smallint("almost_full_threshold_percent").notNull().default(85),
  /** Master switch for e-mail notifications. Off by default: nothing is queued or sent until an admin turns it on. */
  emailNotificationsEnabled: boolean("email_notifications_enabled").notNull().default(false),
  /** Where "new inquiry" alerts go. When empty, the business e-mail above is used. Never invented by the system. */
  staffNotificationEmail: text("staff_notification_email"),
  /** Send customers who gave an e-mail address a "we received your request" message. */
  customerEmailConfirmations: boolean("customer_email_confirmations").notNull().default(true),
  ...timestamps,
}, (t) => [
  check("company_settings_singleton", sql`${t.id} = 1`),
  check("company_settings_threshold", sql`${t.almostFullThresholdPercent} between 1 and 100`),
]);
