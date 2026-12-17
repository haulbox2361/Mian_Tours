# Database Schema

Generated from the live PostgreSQL schema at the end of Part 02. Source of truth: `src/db/schema/*.ts`; migrations in `drizzle/`.

**46 tables** (45 from Part 02, plus `pricing_adjustments` in Part 07), all with Row Level Security enabled (no policies: only the server's privileged connection can read or write). `updated_at` is maintained by the `set_updated_at` trigger.

## Conventions

- UUID primary keys (`gen_random_uuid()`), `created_at` / `updated_at` timestamps on every table (except append-only logs).
- Money = integer minor units (`*_minor`, bigint) + explicit `currency_code` referencing `currencies`. Never floats.
- Soft delete (`deleted_at`) on catalog/content entities so booking history stays valid.
- `is_sample = true` marks seeded development data. Remove with `npm run db:purge-samples`.
- Bookings and inquiries keep name/price snapshots; later catalog edits never rewrite history.
- Seat availability is derived from confirmed and completed bookings; there is no editable remaining-seats column. Two database triggers (`trg_enforce_seat_capacity`, `trg_enforce_capacity_floor`) make overselling impossible even for manual SQL.
- CHECK constraints are written NULL-safe (a NULL comparison passes a CHECK; each is covered by tests).

## Identity, security and configuration

### `currencies`

`code char`, `name text`, `symbol text`, `decimal_places smallint`, `is_active boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Checks: `currencies_code_upper`

### `exchange_rates`

`id uuid`, `base_currency char`, `quote_currency char`, `rate numeric`, `effective_at timestamptz`, `source text?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `base_currency -> currencies`, `quote_currency -> currencies`  
Checks: `exchange_rates_distinct`, `exchange_rates_positive`

### `feature_flags`

`key text`, `enabled boolean`, `description text?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `admin_roles`

`id uuid`, `key text`, `name text`, `description text?`, `permissions jsonb`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `admin_users`

`id uuid`, `email text`, `full_name text`, `password_hash text`, `role_id uuid`, `is_active boolean`, `must_change_password boolean`, `failed_login_count integer`, `locked_until timestamptz?`, `last_login_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `role_id -> admin_roles`  

### `admin_sessions`

`id uuid`, `user_id uuid`, `token_hash text`, `expires_at timestamptz`, `last_seen_at timestamptz`, `ip_address inet?`, `user_agent text?`, `revoked_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `user_id -> admin_users`  

### `password_reset_tokens`

`id uuid`, `user_id uuid`, `token_hash text`, `expires_at timestamptz`, `used_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `user_id -> admin_users`  

### `rate_limits`

`key text`, `window_start timestamptz`, `count integer`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `company_settings`

`id smallint`, `company_name text`, `tagline text?`, `business_description text?`, `about_us text?`, `logo_url text?`, `favicon_url text?`, `primary_phone text?`, `secondary_phone text?`, `whatsapp_number text?`, `business_email text?`, `office_address text?`, `city text?`, `country text?`, `google_maps_url text?`, `working_hours text?`, `main_color text?`, `secondary_color text?`, `homepage_headline text?`, `homepage_description text?`, `hero_image_url text?`, `footer_text text?`, `facebook_url text?`, `instagram_url text?`, `tiktok_url text?`, `youtube_url text?`, `default_currency char`, `almost_full_threshold_percent smallint`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `default_currency -> currencies`  
Checks: `company_settings_singleton`, `company_settings_threshold`

## Geography and destinations

### `countries`

`id uuid`, `iso_code char`, `name text`, `default_currency char?`, `is_international boolean`, `is_enabled boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `default_currency -> currencies`  

### `regions`

`id uuid`, `country_id uuid`, `name text`, `slug text`, `kind text`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `country_id -> countries`  

### `cities`

`id uuid`, `region_id uuid`, `name text`, `slug text`, `latitude double precision?`, `longitude double precision?`, `is_departure_city boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `region_id -> regions`  

### `destinations`

`id uuid`, `slug text`, `name text`, `country_id uuid`, `region_id uuid?`, `city_id uuid?`, `summary text?`, `description text?`, `cover_image_url text?`, `attractions jsonb`, `best_season text?`, `travel_info text?`, `seo_title text?`, `seo_description text?`, `is_published boolean`, `is_featured boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `city_id -> cities`, `country_id -> countries`, `region_id -> regions`  

### `destination_images`

`id uuid`, `destination_id uuid`, `url text`, `alt_text text?`, `caption text?`, `sort_order integer`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`  

### `destination_relations`

`destination_id uuid`, `related_destination_id uuid`, `sort_order smallint`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`, `related_destination_id -> destinations`  
Checks: `destination_relations_not_self`

### `activities`

`id uuid`, `destination_id uuid?`, `name text`, `slug text`, `description text?`, `is_adventure boolean`, `is_active boolean`, `sort_order integer`, `is_sample boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`  

## Catalog (hotels, transport, services)

### `seasons`

`id uuid`, `name text`, `start_date date`, `end_date date`, `priority smallint`, `is_active boolean`, `is_sample boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Checks: `seasons_dates`

### `hotels`

`id uuid`, `slug text`, `name text`, `destination_id uuid`, `category text`, `description text?`, `address text?`, `star_rating smallint?`, `amenities jsonb`, `cover_image_url text?`, `is_active boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`  
Checks: `hotels_category`, `hotels_stars`

### `hotel_images`

`id uuid`, `hotel_id uuid`, `url text`, `alt_text text?`, `sort_order integer`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `hotel_id -> hotels`  

### `room_types`

`id uuid`, `hotel_id uuid`, `name text`, `description text?`, `max_occupancy smallint`, `bed_configuration text?`, `image_url text?`, `is_available boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `hotel_id -> hotels`  
Checks: `room_types_occupancy`

### `room_rates`

`id uuid`, `room_type_id uuid`, `season_id uuid?`, `price_minor bigint`, `currency_code char`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`, `room_type_id -> room_types`, `season_id -> seasons`  
Checks: `room_rates_price`

### `vehicles`

`id uuid`, `slug text`, `name text`, `vehicle_type text`, `description text?`, `passenger_capacity smallint`, `luggage_capacity smallint?`, `image_url text?`, `is_available boolean`, `is_active boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Checks: `vehicles_capacity`, `vehicles_type`

### `vehicle_rates`

`id uuid`, `vehicle_id uuid`, `pricing_model text`, `price_minor bigint?`, `currency_code char`, `season_id uuid?`, `route_label text?`, `destination_id uuid?`, `notes text?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`, `destination_id -> destinations`, `season_id -> seasons`, `vehicle_id -> vehicles`  
Checks: `vehicle_rates_model`, `vehicle_rates_price`

### `services`

`id uuid`, `slug text`, `name text`, `category text`, `description text?`, `pricing_unit text`, `destination_id uuid?`, `is_active boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`  
Checks: `services_category`, `services_unit`

### `service_rates`

`id uuid`, `service_id uuid`, `season_id uuid?`, `price_minor bigint`, `currency_code char`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`, `season_id -> seasons`, `service_id -> services`  
Checks: `service_rates_price`

## Packages and scheduled group tours

### `customers`

`id uuid`, `full_name text`, `phone text`, `phone_normalized text`, `whatsapp_number text?`, `email text?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `tour_packages`

`id uuid`, `slug text`, `title text`, `summary text?`, `description text?`, `duration_days smallint`, `duration_nights smallint`, `starting_price_minor bigint?`, `currency_code char`, `included jsonb`, `excluded jsonb`, `cover_image_url text?`, `seo_title text?`, `seo_description text?`, `is_published boolean`, `is_featured boolean`, `sort_order integer`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`  
Checks: `tour_packages_duration`, `tour_packages_price`

### `tour_package_destinations`

`package_id uuid`, `destination_id uuid`, `position smallint`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`, `package_id -> tour_packages`  

### `package_itinerary_days`

`id uuid`, `package_id uuid`, `day_number smallint`, `title text`, `description text?`, `destination_id uuid?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`, `package_id -> tour_packages`  
Checks: `package_itinerary_day_positive`

### `scheduled_tours`

`id uuid`, `slug text`, `package_id uuid?`, `title text`, `summary text?`, `description text?`, `destination_id uuid`, `departure_city_id uuid`, `departure_date date`, `return_date date`, `duration_days smallint`, `tour_type text`, `price_per_person_minor bigint`, `currency_code char`, `total_seats integer`, `status text`, `meeting_point text?`, `transportation_summary text?`, `accommodation_summary text?`, `included jsonb`, `excluded jsonb`, `booking_terms text?`, `cancellation_policy text?`, `cover_image_url text?`, `seo_title text?`, `seo_description text?`, `is_published boolean`, `is_featured boolean`, `created_by uuid?`, `is_sample boolean`, `deleted_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `created_by -> admin_users`, `currency_code -> currencies`, `departure_city_id -> cities`, `destination_id -> destinations`, `package_id -> tour_packages`  
Checks: `scheduled_tours_dates`, `scheduled_tours_price`, `scheduled_tours_seats`, `scheduled_tours_status`, `scheduled_tours_type`

### `scheduled_tour_itinerary_days`

`id uuid`, `scheduled_tour_id uuid`, `day_number smallint`, `title text`, `description text?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `scheduled_tour_id -> scheduled_tours`  

### `scheduled_tour_images`

`id uuid`, `scheduled_tour_id uuid`, `url text`, `alt_text text?`, `sort_order integer`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `scheduled_tour_id -> scheduled_tours`  

### `scheduled_tour_bookings`

`id uuid`, `reference text`, `scheduled_tour_id uuid`, `customer_id uuid`, `seats integer`, `adults integer`, `children integer`, `status text`, `special_requirements text?`, `price_snapshot jsonb`, `total_minor bigint`, `currency_code char`, `idempotency_key text?`, `assigned_to uuid?`, `confirmed_at timestamptz?`, `cancelled_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `assigned_to -> admin_users`, `currency_code -> currencies`, `customer_id -> customers`, `scheduled_tour_id -> scheduled_tours`  
Checks: `stb_seats`, `stb_status`, `stb_total`

## Custom tour inquiries and quotations

### `custom_tour_inquiries`

`id uuid`, `reference text`, `customer_id uuid`, `status text`, `departure_city text`, `departure_date date`, `return_date date`, `adults smallint`, `children smallint`, `special_requirements text?`, `currency_code char`, `estimated_total_minor bigint?`, `idempotency_key text?`, `plan_fingerprint text?`, `source text`, `assigned_to uuid?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `assigned_to -> admin_users`, `currency_code -> currencies`, `customer_id -> customers`  
Checks: `cti_dates`, `cti_status`, `cti_travelers`  
Indexes: `cti_open_plan_uidx` is a partial UNIQUE index on (`customer_id`, `plan_fingerprint`) for open statuses (`new_inquiry`, `pending_review`, `contacted`, `quotation_sent`): one open inquiry per customer per identical plan (Part 07).

### `pricing_adjustments` (Part 07)

Admin-controlled pricing rules applied on top of a custom trip's priced items: fees, seasonal surcharges, discounts and taxes.

`id uuid`, `name text` (shown to the customer), `kind text` (`fee`, `surcharge`, `discount`, `tax`), `calc text` (`percent`, `fixed`), `percent_bp integer?` (basis points, 1 to 10000: 1600 = 16%), `amount_minor bigint?` (fixed amounts), `currency_code char?` (fixed amounts only), `per text` (`trip` or `person`, fixed only), `applies_to jsonb` (any of `accommodation`, `transport`, `meals`, `services`), `season_id uuid?` (limits the rule to trip days in that season), `code text?` (promo code, discounts only), `valid_from date?`, `valid_to date?` (judged on the departure date), `sort_order integer`, `is_active boolean`, `is_sample boolean`, `created_at`, `updated_at`  \
Foreign keys: `currency_code -> currencies`, `season_id -> seasons` (cascade)  \
Checks: `pa_kind`, `pa_calc`, `pa_per`, `pa_value` (percent rules have a percentage and no amount or currency; fixed rules have a positive amount and a currency and no percentage), `pa_applies_to`, `pa_code_discount_only`, `pa_code_format`, `pa_valid_dates`  \
Indexes: `pa_code_uidx` (unique, case-insensitive promo code), `pa_active_idx`  \
Promo codes are read only on the server and are never sent to the browser.

### `inquiry_destinations`

`id uuid`, `inquiry_id uuid`, `destination_id uuid?`, `destination_name_snapshot text`, `position smallint`, `nights smallint?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `destination_id -> destinations`, `inquiry_id -> custom_tour_inquiries`  

### `inquiry_selections`

`id uuid`, `inquiry_id uuid`, `inquiry_destination_id uuid?`, `kind text`, `hotel_id uuid?`, `room_type_id uuid?`, `vehicle_id uuid?`, `service_id uuid?`, `name_snapshot text`, `quantity integer`, `units integer`, `unit_price_minor bigint?`, `line_total_minor bigint?`, `currency_code char`, `details jsonb`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`, `hotel_id -> hotels`, `inquiry_destination_id -> inquiry_destinations`, `inquiry_id -> custom_tour_inquiries`, `room_type_id -> room_types`, `service_id -> services`, `vehicle_id -> vehicles`  
Checks: `is_kind`, `is_quantity`

### `inquiry_price_snapshots`

`id uuid`, `inquiry_id uuid`, `engine_version text`, `currency_code char`, `breakdown jsonb`, `grand_total_minor bigint`, `per_person_minor bigint?`, `created_at timestamptz`  
(`?` = nullable)  
Foreign keys: `currency_code -> currencies`, `inquiry_id -> custom_tour_inquiries`  

### `quotations`

`id uuid`, `reference text`, `inquiry_id uuid`, `version integer`, `status text`, `currency_code char`, `subtotal_minor bigint`, `discount_minor bigint`, `tax_minor bigint`, `total_minor bigint`, `notes text?`, `valid_until date?`, `pdf_storage_path text?`, `created_by uuid?`, `sent_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `created_by -> admin_users`, `currency_code -> currencies`, `inquiry_id -> custom_tour_inquiries`  
Checks: `quotations_amounts`, `quotations_status`

### `quotation_line_items`

`id uuid`, `quotation_id uuid`, `category text`, `description text`, `quantity integer`, `unit_price_minor bigint`, `total_minor bigint`, `sort_order integer`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `quotation_id -> quotations`  
Checks: `qli_quantity`

### `internal_notes`

`id uuid`, `entity_type text`, `entity_id uuid`, `body text`, `author_id uuid?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Foreign keys: `author_id -> admin_users`  
Checks: `internal_notes_entity`

## Website content, notifications and audit

### `testimonials`

`id uuid`, `customer_name text`, `location text?`, `tour_name text?`, `body text`, `rating smallint`, `avatar_url text?`, `is_published boolean`, `is_featured boolean`, `sort_order integer`, `is_sample boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Checks: `testimonials_rating`

### `faqs`

`id uuid`, `question text`, `answer text`, `category text`, `is_published boolean`, `sort_order integer`, `is_sample boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `website_content`

`key text`, `title text?`, `body text?`, `data jsonb`, `is_published boolean`, `is_sample boolean`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  

### `notifications`

`id uuid`, `channel text`, `recipient text?`, `template_key text`, `payload jsonb`, `status text`, `related_entity_type text?`, `related_entity_id uuid?`, `error text?`, `sent_at timestamptz?`, `created_at timestamptz`, `updated_at timestamptz`  
(`?` = nullable)  
Checks: `notifications_channel`, `notifications_status`

### `audit_logs`

`id uuid`, `actor_id uuid?`, `actor_label text?`, `action text`, `entity_type text`, `entity_id text?`, `summary text?`, `changes jsonb?`, `ip_address inet?`, `user_agent text?`, `created_at timestamptz`  
(`?` = nullable)  
Foreign keys: `actor_id -> admin_users`  

## Migrations

| File | Purpose |
|---|---|
| `0000_init_schema.sql` | All tables, indexes, foreign keys, check constraints |
| `0001_security_and_triggers.sql` | Row Level Security on all tables, `updated_at` triggers |
| `0002_fix_vehicle_rate_price_check.sql` | Fix: NULL-safe price check on `vehicle_rates` (found by tests) |
| `0003_seat_capacity_guards.sql` | Triggers: confirmed seats can never exceed a tour's capacity; capacity can never drop below confirmed seats |
| `0004_pricing_adjustments_and_duplicate_guard.sql` | Part 07: `pricing_adjustments` table (with RLS and `updated_at` trigger), `custom_tour_inquiries.plan_fingerprint` and the one-open-inquiry-per-plan unique index |

Rule: applied migrations are never edited; changes are new migrations. New tables must also get RLS and the `updated_at` trigger (a test fails if RLS is missing).
