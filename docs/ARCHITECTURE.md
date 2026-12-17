# Mian Tours & Travels — Architecture (Part 01)

Status: Part 01 blueprint. No application code yet. Implementation starts at Part 02 after this is approved.

---

## 1. Business analysis

Mian Tours & Travels sells two distinct products:

| | A. Scheduled Group Tours | B. Customized Private Tours |
|---|---|---|
| Who defines the trip | Company | Customer |
| Dates | Fixed departure/return | Customer-chosen |
| Price | Fixed price per person | Computed estimate from catalog rates |
| Capacity | Seat count (hard limit) | None (quotation-based, no fake availability) |
| Customer action | "Reserve Your Seat" | "Submit inquiry / Request quotation" |
| Confirmation | Admin confirms; seats consumed | Admin sends quotation; then confirms |
| Core table | `scheduled_tours` + `scheduled_tour_bookings` | `custom_tour_inquiries` (+ selections, snapshots, quotations) |

They share: customers, destinations, hotels, vehicles, services, media, audit logs, notifications, company settings.
They do NOT share booking logic, status machines or reference formats.

### Assumptions (change anything that is wrong)
1. No online payment at launch. Inquiry → admin contact → confirmation, offline payment. The schema keeps room for a `payments` module later.
2. Customers do not need accounts. Customers are identified by phone/WhatsApp number (deduplicated, not authenticated).
3. Seats are consumed only when an admin marks a booking Confirmed. Pending reservations do not block seats (this avoids fake scarcity and abandoned-hold problems).
4. Estimates are never final. A Quotation is the only binding price document, created by admin.
5. Language: English at launch; schema keeps translatable text columns out of scope for now (can be added in a later phase).
6. Currency: PKR at launch. Every money value is stored with an explicit currency code.

---

## 2. Technical architecture

### Stack decisions

| Concern | Choice | Reason |
|---|---|---|
| Framework | Next.js (App Router), React, TypeScript | As specified; server components for SEO and fast public pages |
| Styling | Tailwind CSS + design tokens (CSS variables) | Reusable design system, easy branding from Company Settings |
| Database | PostgreSQL on Supabase | As specified |
| DB access | Drizzle ORM + drizzle-kit SQL migrations, `postgres` driver | Typed queries, real transactions (`SELECT … FOR UPDATE`), plain SQL migrations |
| Validation | Zod, shared by forms, server actions and API routes | One schema, validated again on the server |
| Admin auth | **Custom** session auth (argon2id, DB-backed sessions, HTTP-only cookie) | See below |
| File storage | Supabase Storage (public bucket for site images, private bucket for quotation PDFs) | Image storage as specified |
| PDF | `@react-pdf/renderer` (server-side) | Quotation PDFs without a headless browser |
| Money | Integer minor units + `currency_code`, calculated with `decimal.js` | Decimal-safe |
| Rate limiting | Postgres table (`rate_limits`) | No extra infrastructure |
| Hosting | Vercel (app) + Supabase (DB/storage) | Simple, documented in Part 12 |
| Tests | Vitest (unit: pricing, seats), Playwright (end-to-end, mobile viewports) | Needed to honestly say "tested" |

### Deliberate deviation: admin auth is not Supabase Auth
Reason: roles, per-action authorization, login throttling, audit logs, and "no public registration" are simpler and safer to control in our own `admin_users` + `admin_sessions` tables. Supabase is used strictly as managed Postgres and storage.

### Database access and security model
- The browser never talks to the database. All reads and writes go through server components, server actions and route handlers.
- The Supabase service-role key and `DATABASE_URL` exist only in server environment variables.
- Row Level Security is enabled on every table with no policies for `anon`/`authenticated`, so even a leaked anon key reads nothing. Public pages read through server code that selects only published data.
- Storage: public bucket is read-only for the public; uploads happen server-side only after an admin permission check.

---

## 3. Modules

### Customer website
Homepage, Destinations (list + detail), Upcoming Tours (list + detail + filters), Tour Packages (list + detail), Custom Tour Planner, About, Contact, Booking Inquiry / Seat Reservation, booking-confirmation page (shows reference), legal pages (Privacy, Terms, Cancellation). International section appears only when enabled by Super Admin.

### Admin (`/admin`)
Dashboard, Destinations, Hotels (+ Room Types, seasonal pricing), Transportation, Services, Tour Packages, Scheduled Tours, Bookings (both types), Quotations, Customers, Company Settings, Website Content (FAQs, testimonials, policies, homepage), Admin Users, Audit Logs.

### Shared server modules (`src/server`)
- `pricing/` — the only place prices are computed
- `bookings/` — reference generation, status machines, duplicate protection
- `seats/` — seat availability and transactional confirmation
- `auth/` — sessions, password hashing, RBAC, rate limiting
- `whatsapp/` — message builders and `wa.me` URL encoder
- `settings/` — cached company settings reader
- `audit/` — audit log writer
- `storage/` — upload helpers

---

## 4. Folder structure

```
mian-tours/
├─ docs/                          # the 7 required documents
├─ drizzle/                       # SQL migrations
├─ public/
├─ src/
│  ├─ app/
│  │  ├─ (site)/                  # customer website
│  │  │  ├─ page.tsx
│  │  │  ├─ destinations/[slug]/
│  │  │  ├─ tours/[slug]/         # scheduled tours
│  │  │  ├─ packages/[slug]/
│  │  │  ├─ plan-your-trip/       # custom planner
│  │  │  ├─ about/ contact/ legal/
│  │  │  ├─ booking/[reference]/
│  │  │  ├─ sitemap.ts  robots.ts
│  │  ├─ admin/
│  │  │  ├─ login/
│  │  │  ├─ (protected)/dashboard, destinations, hotels, ...
│  │  ├─ api/                     # route handlers (webhooks, PDF, exports)
│  ├─ components/
│  │  ├─ ui/                      # design-system primitives
│  │  ├─ site/                    # customer-facing composites
│  │  ├─ admin/                   # tables, forms, layouts
│  ├─ server/                     # modules listed above
│  ├─ db/                         # schema, client, seed
│  ├─ lib/                        # utils, constants, validation schemas
│  ├─ styles/                     # tokens + globals
│  └─ middleware.ts               # coarse gate only; real checks are server-side
├─ tests/ (unit + e2e)
└─ .env.example
```

---

## 5. Database design

### Entity groups

**Identity and config:** `admin_users`, `admin_roles`, `admin_sessions`, `password_reset_tokens`, `rate_limits`, `company_settings` (single row + typed columns), `feature_flags` (e.g. `international_enabled`), `currencies`, `exchange_rates`.

**Geography:** `countries` → `regions` (province/state) → `cities`. `destinations` belong to a city or region.

**Content:** `destinations`, `destination_images`, `activities`, `testimonials`, `faqs`, `website_content` (keyed blocks and legal pages).

**Catalog:** `hotels`, `hotel_images`, `room_types`, `room_rates` (with `season_id`), `seasons`, `vehicles` (transportation), `vehicle_rates` (model: per_day / per_trip / per_km / custom), `services` (meal, guide, activity, transfer, other), `service_rates`.

**Packages and scheduled tours:** `tour_packages`, `package_itinerary_days`, `scheduled_tours`, `scheduled_tour_itinerary_days`, `scheduled_tour_images`, `scheduled_tour_bookings`.

**Custom tours:** `custom_tour_inquiries`, `inquiry_destinations` (ordered), `inquiry_selections` (hotel/room/vehicle/service lines), `inquiry_price_snapshots`, `quotations`, `quotation_line_items`.

**Operations:** `customers`, `internal_notes`, `notifications`, `audit_logs`.

### ER diagram

```mermaid
erDiagram
  countries ||--o{ regions : has
  regions ||--o{ cities : has
  cities ||--o{ destinations : has
  destinations ||--o{ destination_images : has
  destinations ||--o{ activities : offers
  destinations ||--o{ hotels : contains
  hotels ||--o{ room_types : has
  room_types ||--o{ room_rates : priced_by
  seasons ||--o{ room_rates : applies_to
  vehicles ||--o{ vehicle_rates : priced_by
  services ||--o{ service_rates : priced_by

  tour_packages ||--o{ package_itinerary_days : has
  tour_packages ||--o{ scheduled_tours : instantiated_as
  scheduled_tours ||--o{ scheduled_tour_bookings : receives
  customers ||--o{ scheduled_tour_bookings : makes

  customers ||--o{ custom_tour_inquiries : submits
  custom_tour_inquiries ||--o{ inquiry_destinations : visits
  custom_tour_inquiries ||--o{ inquiry_selections : contains
  custom_tour_inquiries ||--o{ inquiry_price_snapshots : priced_by
  custom_tour_inquiries ||--o{ quotations : answered_by
  quotations ||--o{ quotation_line_items : has

  admin_roles ||--o{ admin_users : grants
  admin_users ||--o{ audit_logs : performs
  admin_users ||--o{ internal_notes : writes
```

### Key design rules
- UUID primary keys, plus human-readable `slug` for public entities and `reference` for bookings (`MTT-S-2612-4F7K` scheduled, `MTT-C-2612-9QX2` custom; random suffix, unique index, not sequential).
- `created_at`, `updated_at` on every table; soft delete (`deleted_at`) or `is_active` on catalog entities so historical bookings never break.
- Money: `*_minor bigint` + `currency_code char(3)` with a CHECK against `currencies`. A calculation refuses mixed currencies.
- **History preservation:** bookings store a **price snapshot** (JSON of every line item, rates used, season, currency, pricing-engine version) and denormalized names (hotel name, vehicle name) so later catalog edits or deletions never change past records.
- Seat counts are **derived** from confirmed bookings, never stored as an editable number (see §7).
- Indexes on foreign keys, `slug`, `status`, `departure_date`, `reference`, `customers.phone_normalized`, `created_at` for list screens.
- CHECK constraints: dates (`return >= departure`), seats (`total_seats > 0`, `seats_booked > 0`), non-negative prices.

---

## 6. Customer journey

1. **Discover:** Homepage → Upcoming Tours / Destinations / Packages.
2. **Evaluate:** Tour or destination detail page, itinerary, pricing, seats left.
3. **Act:** either
   - *Reserve a seat* on a scheduled tour, or
   - *Plan Your Trip* (custom) → estimate → submit or WhatsApp.
4. **Submit:** name, phone, WhatsApp, optional email, requirements. No account.
5. **Receive reference:** confirmation page with booking reference and "message us on WhatsApp" button.
6. **Admin follows up** by phone/WhatsApp. Customer never sees a "confirmed" state until admin confirms.

---

## 7. Workflows

### 7.1 Scheduled group tour
```
Admin creates tour (Draft) → publishes (Booking Open)
Customer submits reservation request (seats, passengers, contact)
  → server validates tour is open, seats requested ≤ remaining, creates booking = "Pending"
Admin reviews/calls → clicks Confirm
  → TRANSACTION: lock tour row (SELECT … FOR UPDATE)
                 recompute confirmed seats
                 reject if confirmed + requested > capacity
                 set booking Confirmed, write audit log
  → tour status recomputed (Almost Full at ≥85% by default, configurable; Fully Booked at 100%)
Admin can cancel a booking → seats are released automatically (derived)
```
Remaining seats = `total_seats − SUM(seats) of Confirmed bookings`. Because it is derived inside the same locked transaction, two admins confirming at once cannot oversell.

Tour statuses: Draft, Booking Open, Almost Full, Fully Booked, Departure Confirmed, Cancelled, Completed. Cancelled/Completed/Draft never appear in "Upcoming". Past-departure tours drop off automatically.

Customer-side display note: because pending requests do not hold seats, the reserve form says "Your request is sent for confirmation; your seat is held once our team confirms."

### 7.2 Custom private tour
```
Planner steps: Destinations → Travel details → Hotels (per destination) → Transport → Services → Review
  → Suggested itinerary (clearly labelled "Suggested plan, not a confirmed arrangement")
  → Server-side estimate
  → Submit inquiry (contact details) OR open WhatsApp with prefilled message
Server on submit: re-validate everything, re-price from DB, write inquiry + selections + price snapshot
Admin: New Inquiry → Pending Review → Contacted → Quotation Sent → Confirmed / Cancelled → Completed
```
Planner state lives in the browser (and URL/session storage) only until submit; nothing is trusted from the client except IDs and quantities.

### 7.3 Booking statuses
Custom inquiry: New Inquiry, Pending Review, Contacted, Quotation Sent, Confirmed, Cancelled, Completed.
Scheduled booking: Pending, Contacted, Confirmed, Cancelled, Completed (plus Waitlisted is *not* built at launch).
Transitions are enforced in `server/bookings` (e.g. cannot jump from Cancelled to Completed), each transition audit-logged.

### 7.4 Duplicate prevention
Client sends an idempotency key per submission; server stores it with a unique index. Additionally a short-window check on same phone + same tour/plan hash. Double-click or retry returns the original reference.

---

## 8. Dynamic pricing engine (design)

Single module: `server/pricing`. Pure function: `(selections, dates, travelers, currency, now) → PriceBreakdown`.

Inputs resolved from the database only; client sends IDs and quantities.

| Component | Formula |
|---|---|
| Accommodation | Σ per destination: `nightly_rate(season by each night) × rooms × nights` (rooms derived from travelers/occupancy, editable by customer) |
| Transportation | by model: `per_day × days`, `per_trip`, `per_km × distance` (distance supplied by admin per route or flagged "custom quotation") |
| Meals | `meal_rate × quantity` (quantity = travelers × meals selected × days) |
| Services | `rate × quantity` per pricing unit (per person / per day / flat) |
| Other | taxes, fees, seasonal surcharges (configured), discounts (configured, optional) |

Output: subtotals per category, discounts, taxes, **estimated** grand total, per-person estimate, list of line items, warnings (e.g. "vehicle price on request"). Seasonal rates: each night looks up the season covering that date, falling back to the base rate.

Rules: rounding only at the end of each line (half-up, documented), no floating point, mixed currencies throw. The snapshot stores the breakdown and `engine_version`. An estimate is labelled "Estimated"; a Quotation (admin-edited) is labelled "Quotation" and is the only figure that can become final.

Unit tests (Part 07) cover seasons crossing nights, per-km, custom-quote items, discounts, currency mismatch.

---

## 9. Security architecture

**Authentication:** no public registration. First Super Admin created via a one-time CLI seed script (`npm run admin:create`) that reads credentials interactively, refuses to run if a Super Admin exists. Passwords hashed with argon2id. Sessions are random 256-bit tokens; only the SHA-256 hash is stored in `admin_sessions`; cookie is `HttpOnly; Secure; SameSite=Lax`, with idle and absolute expiry. Password reset: single-use, short-lived hashed tokens; because email is not guaranteed at launch, reset can also be performed by a Super Admin.

**Authorization:** role → permission map checked inside every server action / route handler (`requirePermission('bookings:update')`). Middleware only redirects unauthenticated users for UX; it is never the security boundary. Booking Staff queries are scoped to assigned inquiries.

| Role | Access |
|---|---|
| Super Admin | Everything, including admin users, settings, feature flags, audit logs |
| Manager | Tours, hotels, destinations, transport, services, packages, bookings, quotations, customers |
| Booking Staff | Assigned inquiries and booking operations, notes, customer contact |

**Request protection:** Zod validation on every input; Server Actions' built-in origin checks plus an explicit CSRF token on route-handler mutations; login rate limiting (per IP and per account) via `rate_limits`; public form rate limiting and a honeypot field; security headers (CSP, HSTS, X-Frame-Options, Referrer-Policy); uploads checked for type, size, and re-encoded images.

**Data protection:** customer PII visible only to roles with `customers:read`; no secrets in client bundles; `.env.example` documents variables; errors returned to clients are generic, details go to server logs; audit log records actor, action, entity, before/after summary, IP, timestamp.

---

## 10. WhatsApp integration

- `wa.me/<number>?text=<encoded>` where the number comes from Company Settings (digits normalized to international format). If the number is empty, WhatsApp buttons are hidden, never replaced with a fake number.
- Message builders for: scheduled tour inquiry, custom tour inquiry, quotation request, and admin→customer quotation share. Content: name, reference, tour/destinations, dates, travelers, hotel, transport, services, estimated price, requirements.
- Order of operations: the inquiry is **saved first** and gets a reference, then WhatsApp opens with that reference. Opening WhatsApp never changes status. Messages are length-checked and URL-encoded.
- Email: abstracted `Notifier` interface with a no-op implementation now; SMTP/Resend provider configured later via env vars and an admin toggle.

---

## 11. International expansion plan

Already provided by the schema above: `countries/regions/cities`, `currencies`, `exchange_rates`, per-record `currency_code`, `feature_flags.international_enabled`. Launch seeds only Pakistan and PKR. Everything international is hidden at the query level, not just in the UI, until a Super Admin enables it. Future modules (flights, visas, insurance, international transfers) will be added as new tables referencing the same `inquiry_selections` pattern, so none of the current design needs to change. No cross-currency summing: a booking lives in one currency; conversion, if ever used, happens on display only with a stored rate and date.

---

## 12. Development roadmap

| Phase | Output | Exit test |
|---|---|---|
| 01 | This blueprint + docs | Approved by you |
| 02 | Project foundation, migrations, seed data | App boots, DB connects, CRUD works |
| 03 | Design system | Component gallery page reviewed on mobile and desktop |
| 04 | Customer website, SEO | Pages render from DB, Lighthouse/SEO checks |
| 05 | Upcoming tours, seat logic | Concurrency test: parallel confirms never oversell |
| 06 | Custom tour planner | End-to-end planner run on mobile viewport |
| 07 | Pricing engine, booking submission | Unit tests on every formula, duplicate-submit test |
| 08 | Admin dashboard | Every CRUD screen verified against DB |
| 09 | Auth, roles, company settings | Permission-bypass tests, settings reflect site-wide |
| 10 | WhatsApp, notification hooks | Encoded messages verified |
| 11 | International readiness | Feature flag hides/shows correctly |
| 12 | QA, security, performance, deployment | Launch criteria checklist |

Phases are cumulative: nothing is restarted and no working feature is rewritten without reason.

---

## 13. Deployment recommendation

Vercel (Next.js app, preview deployments per branch) + Supabase (Postgres with daily backups, Storage). Separate Supabase projects for development and production. Migrations applied by CI before deploy. Custom domain with HTTPS via Vercel. Backups: Supabase automated backups plus a scheduled `pg_dump` copy stored off-platform. Full instructions go in `DEPLOYMENT_GUIDE.md` in Part 12.

---

## 14. Business decisions needed later (not blocking Part 02)

These are real business facts I will not invent; I will build with configurable fields and ask when we reach the relevant phase: cancellation and refund terms, deposit expectations, the exact "Almost Full" threshold, vehicle list with real rates, and real hotel and tour data to replace the labelled sample records.

---

## Implementation notes (added in Part 02)

- Implemented as designed. Next.js 16 (App Router, Cache Components enabled by the starter), Drizzle ORM, `postgres` driver, Zod 4.
- `src/db/client.ts` is `server-only`; the DB is never reachable from client bundles.
- Prepared statements are disabled (`prepare: false`) so the same code works with Supabase's transaction pooler.
- Role permissions live in `src/lib/permissions.ts` and are mirrored into `admin_roles` by the seed.
- Fonts: system font stack for now (the starter's Google font was removed); typography is chosen in Part 03.
- Not yet built (by design): admin authentication, any write endpoint exposed over HTTP, image storage integration. No unauthenticated mutation route exists.

### Part 04 notes
- Public pages are Cache Components routes: a prerendered shell plus per-request database content, so admin edits show instantly. Tag-based caching with revalidation from the admin can be added in Part 12 if load requires it.
- Not-found inside a streamed page can only return HTTP 200 + noindex, so `src/proxy.ts` pre-checks detail URLs and returns a real 404.
- `show_sample_data` is read by every public query and by the 404 check.

### Part 05 notes
- Transactions must never call the global connection pool: read settings before `db.transaction(...)`, then pass values in. Reading through `db` from inside a transaction deadlocks the pool under load (found by the concurrency tests).
- Lock order for anything touching seats: tour row first, then booking row.
- In single-table queries Drizzle omits the table name, so correlated sub-queries must reference `scheduled_tours.id` explicitly.

### Part 06 notes
- The planner is one client component (`src/components/planner/trip-planner.tsx`) over a catalog loaded on the server (`src/server/planner/catalog.ts`) with the same visibility rules as the public site and in the default currency only. Pure rules live in `src/lib/planner.ts` (validation, nights, seasonal rate choice, itinerary, WhatsApp message) and `src/lib/planner-estimate.ts` (estimate), so browser and server run the same code but only the server's result is trusted.
- Every night of a trip is spent in exactly one destination (0 nights = pass-through). Accommodation, transport and services are optional; what is not chosen is simply not priced.
- Rates: highest-priority active season containing the date, else the base rate. Rooms and services must have a base rate to be offered. Vehicles are priced per day (each day's rate) or per trip; per-km, custom-quote and route-specific vehicle rates are quoted by staff and excluded from totals.
- Submitting writes inquiry, destinations, selections and an immutable price snapshot in one transaction; an idempotency key makes retries safe. Opening WhatsApp saves nothing.
- Server actions return `{ ok, data }` or `{ ok: false, error, code, fieldErrors }`; a plan error carries `fieldErrors._step` (the screen to return to).

### Part 07 notes
- One pricing engine (`src/lib/pricing.ts`) turns group subtotals plus the admin's rules into totals. Order: subtotal, then fees and surcharges, then discounts (never below zero), then taxes on the net amount. Integer minor units, basis points, half-up rounding per rule, so displayed lines add up exactly. The planner builds the lines (`planner-estimate.ts`); the engine adds the rules. A staff quotation (Part 08) totals its lines with the same engine and stores the result in `quotations` using `quotationAmounts()`.
- Rules live in `pricing_adjustments` and are loaded only on the server (`src/server/planner/adjustments.ts`). The browser receives only the lines that applied to its trip, never the rule list or promo codes.
- Estimate vs quotation: the customer's number is always an estimate (`priceKind: "estimate"`) stored on the inquiry and its immutable price snapshot; a final quotation is a separate record created by staff. They never overwrite each other.
- Duplicate protection: idempotency key (retries), a plan fingerprint with a partial unique index (same customer, same trip, still open), honeypot and rate limits. The database enforces the second layer, so parallel requests cannot create two open inquiries for the same trip.
- Custom inquiry statuses have their own machine (`src/lib/inquiry-status.ts`), separate from scheduled-tour reservations; changes go through `changeInquiryStatus()` (permission, row lock, audit).

