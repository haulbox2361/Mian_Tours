# Development Progress

## Part 01 — Architecture: DONE
Blueprint approved. See `ARCHITECTURE.md`.

## Part 02 — Foundation & Database: DONE (with known limits below)

Implemented
- Next.js 16 + TypeScript + Tailwind project, ESLint, `typecheck` script.
- PostgreSQL schema: 45 tables via Drizzle, 3 migrations, RLS on every table, `updated_at` triggers.
- Env validation (Zod), DB client (server-only), centralized errors (`AppError`, `toResult`), validation helpers, error/404 pages, `/api/health`.
- Role/permission definitions; first data-access module (destinations) with validation.
- Seed: reference data (PKR, future currencies inactive, roles, Pakistan, regions, cities, feature flags, empty company settings) and clearly labelled `[SAMPLE]` records (7 destinations, hotels, rooms, rates, 8 vehicles, 8 services, 2 packages, 3 scheduled tours, FAQ, testimonial). Purge script included.

Tested (automated, real PostgreSQL 16, separate `_test` database): 26 tests — connection, RLS on all tables, updated_at trigger, 10 constraint rejections, destination create/read/update/duplicate/validation/soft-delete, error non-leakage, seed contents, role permission rules.
Tested manually: production build, `/` renders DB data, `/api/health` 200, 404, 503 when DB stopped and recovery.

Bug found and fixed by tests: `vehicle_rates_price` CHECK let NULL prices through for non-custom rates (migration 0002).

Known limits / not done yet
- Not tested against a real Supabase project (only local PostgreSQL 16).
- Admin UI for managing records does not exist yet (Part 08); CRUD is exercised through the server module and tests, not through a screen. No unauthenticated write endpoint was added on purpose.
- Admin authentication is Part 09. No admin user exists yet.
- Image storage not integrated (image URL columns are empty in the seed).
- Sample prices are placeholders, not real rates.
- Sample data shows on the site until purged or until the `show_sample_data` flag is switched off (honoured by every public page since Part 04).
- `docs/DATABASE_SCHEMA.md` is generated; regenerate after schema changes.



## Part 03 — Brand identity & design system: DONE (visual review pending, see limits)

Implemented
- Tokens in `src/app/globals.css`: colours (white, light grey, off-white, deep charcoal, forest green `#1f4d3a`, muted blue `#46688c`, status colours), radii, shadows, type scale (display, h1-h3, lead), motion easing, reduced-motion support. Brand colours are CSS variables, so Company Settings can override `--brand` / `--accent` later without touching components.
- Typography: Inter Variable, self-hosted via `@fontsource-variable/inter` (no external font request).
- Components (`src/components/ui`): Button/ButtonLink (4 variants, 3 sizes, loading), Input/Textarea/Select, Field (label, hint, error, aria wiring), Card, Badge, StatusBadge (tour + inquiry statuses in one mapping), Table, Modal, Dropdown, Spinner/Skeleton, EmptyState/ErrorState, Container/Section/SectionHeading.
- Site components (`src/components/site`): text-based Logo (swaps to the uploaded logo image when Company Settings has one), SiteHeader (sticky, translucent, inline nav on large screens, menu button below `lg`, active page marked), navigation config that hides International until enabled.
- Internal gallery `/design-system` (noindex; 404 in production unless `ENABLE_DESIGN_GALLERY=true` at build time).

Tested
- 53 new automated tests (79 total, all passing): 25 on design tokens (WCAG contrast computed from the real CSS), 28 component behaviour tests in jsdom (button states, form accessibility wiring, modal focus trap / Escape / backdrop / focus return / scroll lock, dropdown keyboard navigation, header mobile menu, logo swap, nav rules, status labels).
- Mutation check: deliberately broke the modal Escape handler and the field error wiring; tests failed as they should, then passed after restoring.
- Production build; gallery rendered over HTTP and inspected (labels match controls, no duplicate ids, statuses, noindex, 404 when gated).
- Lint and typecheck clean.

Problems found by the tests and fixed
- Tertiary text colour was 4.3:1 on white (placeholder text) -> darkened to 5.1:1.
- Form field and secondary-button borders were about 1.7:1 -> new `--control-border` token at 3.4:1 (WCAG 1.4.11).

Known limits
- **No browser was available in the build environment** (browser download is blocked), so there are no screenshots and no real-device responsive test. Layout is built mobile-first with Tailwind breakpoints and checked structurally, but needs your eyes on `/design-system` at phone, tablet and desktop widths. Visual and responsive QA with a real browser is scheduled for Part 12, and I recommend a quick look now.
- Header links (Destinations, Upcoming Tours, Tour Packages, About, Contact, Plan Your Trip) point to pages built in Part 04. The header is NOT mounted site-wide yet, so no visitor sees a dead link.
- Logo is a text wordmark with a simple mark; image upload UI is part of Company Settings (Part 09).
- No photography yet; image slots use neutral placeholders until Supabase storage and real photos (Part 04).


## Part 04 — Customer website & homepage: DONE (visual review pending, see limits)

Implemented
- Public site in `src/app/(site)`: Home (all 11 sections), Destinations list + detail, Upcoming Tours list + detail, Tour Packages list + detail, Plan Your Trip, About Us, Contact Us, legal pages (`/legal/privacy-policy | terms | cancellation-policy`), header + footer, skip link.
- Every piece of content comes from the database: headline/description/hero image/contact details/social links (Company Settings), destinations, tours, packages, hotels (with "from" nightly price), vehicles (rate or "Price on request"), activities, FAQs, testimonials, "Why choose us" and "How it works" blocks. Rendering is per request (static shell + streamed data), so admin changes appear immediately, with no rebuild.
- Contact buttons (WhatsApp, call, email), footer details, social links and legal links appear only when configured. Nothing is invented; empty states are shown instead.
- Visibility rules in one place (`src/server/public`): only published, non-deleted records; upcoming lists exclude draft, cancelled, completed and past tours; departure "today" uses Pakistan time; sample records obey the `show_sample_data` flag.
- Real HTTP 404s for unknown destination / tour / package / legal URLs via `src/proxy.ts` (it reuses the pages' own visibility conditions and fails open if the check errors).
- SEO: per-page title and description, canonical URLs, complete Open Graph + Twitter data, `sitemap.xml` (static pages + live destinations, tours, packages, legal), `robots.txt` (blocks /admin, /api, /design-system), JSON-LD (TravelAgency, FAQPage, TouristDestination, TouristTrip + Offer, BreadcrumbList) built only from fields that exist and escaped against script injection.
- Seed extended: sample activities, content blocks, relative tour dates for new installs.

Tested
- 130 automated tests pass (51 new): 13 on formatting / WhatsApp / SEO helpers, 21 on the public data layer against PostgreSQL (visibility rules, Pakistan-time boundary, sample switch, hotel "from" price ignores seasonal and closed rooms, related destinations, proxy-vs-page agreement), 16 on site components (contact buttons hidden when unset, cards, footer, hero, FAQ, JSON-LD escaping).
- Mutation check: letting cancelled tours through made 2 tests fail; restored.
- Production build run over HTTP: all pages 200; unknown slugs 404; homepage has one h1, all 11 sections, canonical, OG, JSON-LD; destination page shows all required blocks; sitemap (18 URLs) and robots verified.
- Live-change proof: edited Company Settings, a legal page and the sample flag directly in the database; the running site reflected phone/WhatsApp/email/address/social/headline/about/legal page/sitemap entry/sample hiding immediately, then everything was restored.

Known limits / not done
- **No real browser available**, so no screenshots and no real-device responsive check; the layout is mobile-first and structurally verified only. Please review the site in a browser (phone and desktop widths).
- **No photography yet.** Image slots show a branded placeholder until images are uploaded (admin upload: Parts 08/09, storage: Supabase). Remote images are plain `<img>` for now; image optimisation is configured with storage.
- **Upcoming Tours** list and detail are read-only: no filters, no remaining seats, no "Reserve Your Seat" button yet. These belong to Part 05 and are deliberately not faked.
- **Plan Your Trip** is a contact page until the planner exists (Part 06).
- Contact page shows details and buttons but has no message form (inquiry storage arrives with the booking engine, Part 07).
- International Tours link stays hidden (Part 11).
- "Why choose us" / "How it works" / FAQ / testimonials currently exist only as sample records; real content must be entered in the admin (Part 08) before the sample data is purged for launch.
- Search-engine tags use `NEXT_PUBLIC_SITE_URL`, which must be set at build time for production.
- Not tested against Supabase or a deployed host.


## Part 05 — Upcoming tours & departures: DONE (admin screens deferred, see limits)

Implemented
- **Seat model** (`src/lib/tour-status.ts`): remaining = capacity minus seats of confirmed (and completed) bookings. Nothing stores "remaining". Pending requests never hold seats. Status is derived from seats: Booking Open, Almost Full (>= 85%, configurable in Company Settings), Fully Booked; Draft, Departure Confirmed, Cancelled, Completed are set by admins and never overridden.
- **Overselling is blocked at three layers:** (1) server validation of every request, (2) confirmation runs in one transaction that locks the tour row first, (3) database triggers (migration `0003`) that reject confirmed seats above capacity and capacity below confirmed seats, even for hand-written SQL.
- **Customer reservations** (`src/server/reservations.ts`, form on the tour page): no account; name, phone, optional WhatsApp/email, adults, children, requirements. Server validates, recalculates the price (client prices are ignored), stores a price snapshot, creates a unique reference `MTT-S-YYMM-XXXXXX`, de-duplicates customers by phone number (any format), is idempotent against double submits, allows one open request per phone per tour, has a honeypot and per-IP rate limiting (8 per 10 minutes).
- **Public pages:** tour cards show photo, title, destination, departure city, dates, duration, price, total and remaining seats, transport, stay, status, View Details and Reserve Your Seat (only when reservable). Filters (destination, departure city, date range, budget, duration, tour type) live in the URL, only offer values that exist, and ignore invalid input. Tour page has seats meter, itinerary, photos, included/excluded, terms, cancellation policy and the reservation form. Fully booked tours show a clear message instead of a button.
- **Admin services** (`src/server/admin`): create, edit, reschedule, change price and capacity, publish/unpublish, feature, set status (manual statuses only), duplicate (details, itinerary, photos; never bookings), soft-delete (refused when bookings exist), replace itinerary, add/remove/reorder photos, list tours with live seat figures, list bookings per tour, confirm / contact / cancel / complete bookings with a status machine (cancelled and completed are final), internal notes. Each action checks permissions on the server (`tours:*`, `bookings:*`) and writes an audit log entry.

Tested (212 automated tests pass; 82 new in this part)
- Pure rules: status thresholds, reservability, Pakistan-time boundary, booking status machine, filter parsing, seat wording.
- Real PostgreSQL: full admin and reservation flows, permission checks, audit entries, price snapshots surviving price changes, itinerary and photo rules, duplication, filters.
- **Concurrency:** 20 simultaneous confirmations of a 10-seat tour yield exactly 10 successes; mixed party sizes racing never exceed capacity; direct SQL over capacity is rejected by the database; the 5-run repeat of the seat suite was stable.
- Mutation checks: making pending requests hold seats failed 6 tests; letting cancelled tours through failed 2 (Part 04).
- Over real HTTP against the production build: list, 10 filter combinations, hostile parameters (all 200), form submission without JavaScript (valid, retry, duplicate, oversize, invalid, honeypot, client price tampering, rate limit), and the seat count moving after a confirmation; dev data cleaned up afterwards.

Bugs found by the tests and fixed
- Database connection-pool deadlock under concurrent confirmations (a transaction asked the pool for a second connection to read a setting). Settings are now read before the transaction.
- Admin list showed 0 seats used: a sub-query column lost its table name.
- A malformed date in the URL (`?from=2027-13-45`) crashed the tours page; now ignored.
- A parallel retry of the same form could hit the duplicate-request guard instead of being recognised as a retry.
- References lengthened to 6 characters (collision margin).

Known limits / assumptions to confirm
- **No admin screens yet.** The operations above exist as tested, permission-checked services, but the dashboard (Part 08) and secure login (Part 09) are needed before the owner can use them from a browser. I did not expose any unauthenticated admin endpoint. Until then, tours are managed through the database/seed.
- **Children** count as a seat and pay the full per-person price (no child pricing is configured). Please tell me if children should be priced differently.
- **Pending requests do not hold seats** (as agreed in the architecture); the form says so. Two customers can therefore both have pending requests for the last seats; whoever the admin confirms first gets them.
- No waitlist, no online payment, no email/WhatsApp notifications to the admin yet (Part 10); new requests appear in the admin once Part 08 exists.
- Cancelling a tour does not auto-cancel its bookings (history is preserved; the admin decides).
- The "Almost Full" threshold is stored in Company Settings (default 85%); its editing screen is Part 09.
- No browser available in the build environment: layout still needs a visual check on phone and desktop.

Next: Part 06 — Custom Tour Planner.

## Part 06 — Custom tour planner: DONE (visual review pending, see limits)

Note: the earlier Part 06/07 files described in these notes (`src/lib/planner.ts`, `src/server/planner/quote.ts`, `src/lib/pricing.ts`, `/plan-your-trip/build`, `tests/planner.test.ts`) were not present in the project files supplied for this work, so Part 06 was built fresh on top of Part 05 rather than finished from them. Nothing of Part 05 was changed.

Implemented (all 8 steps of the spec, at `/plan-your-trip`)
1. **Destinations:** one or many, add / remove / reorder (up and down buttons, keyboard accessible).
2. **Travel details:** departure city (from cities flagged as departure cities), dates, adults, children, total travellers, and nights per destination (auto-split evenly, editable, live "n of N nights planned").
3. **Accommodation:** per destination with nights: hotel cards (photo, type, stars, "from" price), filter by type (luxury, resort, hotel, guest house, budget), room types with capacity, bed set-up, nightly price, photos and a room count; "I will arrange my own stay" for any destination.
4. **Transport:** vehicles with seats, luggage, rate and a pricing option (per day, whole trip, per km, price on request) and a vehicle count; or none.
5. **Services:** meals, guides, sightseeing, adventure, bonfire, airport transfer, other, grouped, with quantities; destination-specific services only appear if that destination is on the trip.
6. **Review:** every selection, Edit buttons back to the right step, and a list of anything that must be fixed.
7. **Suggested itinerary:** day by day, built from the choices and from the attractions the admin entered for each destination. No times, no invented availability. Labelled "Suggested plan, not a confirmed booking".
8. **Estimate and submit:** server-calculated breakdown (accommodation, transportation, meals, additional services, subtotals, estimated total, per person), contact form (no account), **Send Inquiry** (saved) and **Send plan on WhatsApp** (opens a prefilled message; saves nothing, confirms nothing).

Server rules
- The plan is validated in the browser only to guide the customer; the server validates again (`validatePlan`) before pricing or saving. Prices are never read from the browser.
- Catalog (`src/server/planner/catalog.ts`) uses the same visibility rules as the public site (published, active, not deleted, sample data only while `show_sample_data` is on, rooms and vehicles only while available) and loads **only the default currency**. A room or service with no base rate in that currency is not offered (some dates could not be priced). A vehicle without a usable rate is offered as "price on request".
- Estimate (`src/lib/planner-estimate.ts`): integer minor units, no floating point; hotel nights priced night by night so seasonal rates apply to the right dates (highest-priority season wins, base rate otherwise); vehicles per day use each day's rate; per-person amount rounds half up (decimal.js). Per-km vehicles and price-on-request vehicles are shown as "To be quoted" and left out of the total, with a note. Nothing is invented.
- Inquiry saving (`src/server/planner/trip.ts`): customer upsert by phone, reference `MTT-C-YYMM-XXXXXX`, inquiry (`new_inquiry`), destinations (with name snapshots), selections (with price lines) and an immutable price snapshot, all in one transaction. Idempotency key makes retries and double-clicks safe; honeypot; 8 submits and 60 previews per 10 minutes per IP.

Files
- New: `src/lib/planner.ts`, `src/lib/planner-estimate.ts`, `src/server/planner/catalog.ts`, `src/server/planner/trip.ts`, `src/app/(site)/plan-your-trip/actions.ts`, `src/components/planner/` (bits, step-destinations, step-travel, step-stay, step-transport, step-services, step-review, step-itinerary, step-estimate, trip-planner), `tests/planner.test.ts`, `tests/planner-server.test.ts`, `tests/planner-ui.test.tsx`.
- Modified: `src/app/(site)/plan-your-trip/page.tsx` (the contact placeholder is replaced by the planner; it falls back to contact buttons if no destinations or departure cities exist), `docs/*`.
- Database: **no schema or migration changes** (the Part 02 tables `custom_tour_inquiries`, `inquiry_destinations`, `inquiry_selections`, `inquiry_price_snapshots` were already right).

Tested (328 tests pass in total; 116 are new for this part)
- 66 rule tests (`planner.test.ts`): nights, seasonal rate choice (boundaries, overlapping seasons, fallbacks), every validation rule, estimate arithmetic (seasonal splits, per-day/per-trip/per-km/custom-quote, per-person services, rounding half up with exact integers), itinerary (no times, no invented sights, pass-through stops, same-day trip), plan normalisation, WhatsApp message and encoding.
- 26 database tests (`planner-server.test.ts`, real PostgreSQL): catalog visibility (inactive, deleted, unavailable, unpublished, sample flag, foreign currency, base-less rates, route-specific rates), seasonal pricing from the database, tampered prices ignored, rejection of bad plans with the screen to return to, inquiry/destination/selection/snapshot rows, snapshot unaffected by later rate changes, idempotency, **8 parallel identical submits create exactly one inquiry**, customer de-duplication, nothing saved on invalid input.
- 24 screen tests (`planner-ui.test.tsx`, jsdom, driving the real component through all 8 steps): gating of every step, reorder, night split, capacity warnings, pricing options, quantity limits, review edits, itinerary labelling, estimate figures checked against a hand calculation, submit payload (no price sent), retry keeps the same key, server field errors, WhatsApp link content and hiding, honeypot, reset, stepper access.
- Mutation checks: ignoring seasons (13 tests failed), removing the room-capacity check (4), rounding down (1), ignoring children (4), skipping server re-validation (2). All caught; code restored.
- Production build, then over real HTTP against it: page 200 with no secrets in the HTML; the real server actions called directly: a hand-calculated trip (hotel crossing a season boundary + SUV per day + breakfast) came back as exactly 9,180,000 minor units; tampered prices ignored; past date, too-small rooms and garbage input rejected; submit saved the expected rows; retry returned the same reference; honeypot rejected; rate limit allowed 8 and blocked the 9th and 10th, and a different IP was unaffected. Test data removed afterwards.
- Lint and typecheck clean.

Bugs found by the tests and fixed
- Plan normalisation re-split nights whenever they did not add up, so a customer's own change (+1 night in one place) was undone instantly. It now re-splits only when the trip length or the set of destinations changes, and reordering keeps each destination's nights (regression tests added).
- The route panel's "Remove X" button had the same accessible name as the card button; renamed "Remove X from route".

Known limits / assumptions to confirm
- **No real browser was available in the build environment**, so there are no screenshots and no real-device responsive check. Screens are mobile-first and tested for behaviour in jsdom and over HTTP, but need your eyes on phone, tablet and desktop widths.
- Children count as travellers for rooms, vehicles and per-person prices (same rule as Part 05). Please tell me if children should be priced differently.
- This is an **estimate only** (Part 07 added fees, surcharges, discounts, taxes and promo codes to it; the final quotation is created by staff in Part 08).
- Per-km and price-on-request vehicles, and route- or destination-specific vehicle rates, are quoted by staff and excluded from the total. Service rates use the season of the departure date; vehicle per-day and hotel rates use each date's season.
- Rooms and services with no base (non-seasonal) rate in the default currency are hidden from the planner. Admins should always set a base rate.
- The whole catalog is sent to the browser with the page (public data, fine for the current size); load it per destination if the catalog grows to hundreds of hotels.
- Suggested itinerary places the chosen hotel on each night but does not assign meals, guides or activities to particular days (that would be invention).
- Existing behaviour found, not changed: `room_rates` has a unique index on (room type, season) that ignores currency, so one room can hold only one base rate in total; multi-currency hotels will need separate room types or an index change in Part 11. Customer de-duplication by phone (Part 05) strips punctuation only, so `0300 1234567` and `+92 300 1234567` count as different customers.
- Not tested against a real Supabase project or a deployed host.
- No email or admin notification of new inquiries yet (Part 10); new inquiries appear in the admin once its inquiry screens exist (Part 08). Opening WhatsApp never changes any status.
- The Part 08 files for vehicles/services admin pages import `@/lib/admin-auth`, which was not in the supplied files, so they could not be compiled here and were left out of this work untouched.

Next: see Part 07 below (done).

## Admin bookings screen (early slice of Part 08)
`/admin/bookings`: view requests, mark contacted, confirm, cancel. Locked by a temporary Basic-auth password (`ADMIN_PASSWORD`), no login rate limit; replace in Part 09. Only the password check was tested; screen not built, typechecked or run. Tour create/edit screens still missing.

## Part 07 — Pricing and booking engine: DONE (admin screens for the rules belong to Part 08)

Note: the earlier Part 07 files described in previous notes (`src/lib/pricing.ts` with a Node shim, `src/server/planner/quote.ts`, `/plan-your-trip/build`) were never in the supplied project. Part 07 builds on the Part 06 estimate instead; the old notes about them are replaced by this section.

Implemented
- **Central pricing engine** (`src/lib/pricing.ts`, pure, decimal-safe): turns the priced items of a trip plus the admin's rules into the numbers shown to the customer. Order: subtotal (accommodation, transport, meals, services) → fees and seasonal surcharges added → discounts taken off (never below zero) → taxes added on the amount after discounts → estimated grand total → per person (rounded half up). Percentages are stored as basis points; every rule is rounded half up to a whole minor unit on its own, so the lines on screen always add up to the total exactly. Nothing is applied when nothing could be priced.
- **Rules come from the database, not from code:** new table `pricing_adjustments` (fee, surcharge, discount, tax; percent or fixed; per trip or per traveller; limited to price groups, a season, and/or departure dates; optional promo code on discounts; active switch; sample flag). Fixed amounts carry a currency and are ignored if it differs from the trip's, so currencies never mix. Seasonal percent rules are prorated by the share of trip days inside the season; a fixed seasonal rule applies once if any trip day is in the season.
- **Optional discounts (promo codes):** a discount with a code applies only when the customer enters it (any capitalisation, spaces ignored). An unusable code never breaks the estimate: it comes back as "not valid" and the discount is simply absent; at submit time an invalid code stops the submission with a field error so nobody is surprised later. Codes are loaded only on the server and are never sent to the browser. Guessing is limited to 20 code attempts per 10 minutes per IP.
- **Prices update dynamically:** a live "Estimated so far" bar on steps 3-6 asks the server (debounced) whenever the choices change, keeps the previous figure dimmed while the new one arrives, and stays hidden for an invalid plan or when nothing is priced. The browser never calculates a price.
- **Estimate screen:** the table now shows the four group subtotals, then Subtotal, Other charges, Discounts (shown as negatives), Taxes, the estimated total and the per-person cost, each rule with a plain-English explanation ("10% on accommodation, transportation · applies to 2 of 4 days"). A discount-code box sits above the contact form.
- **Estimated vs final quotation are distinct:** every customer-facing number is labelled and stored as an estimate (`priceKind: "estimate"`, engine `plan-estimate-2`, on the inquiry and its immutable price snapshot, which now also records every rule line and the code entered). Final quotations are a separate table (`quotations`), written only by staff; `quotationAmounts()` maps the engine's totals onto its columns so Part 08 reuses the same engine. A test proves submitting creates no quotation.
- **Booking workflow:** no account needed; name, phone, WhatsApp, optional email and requirements; unique reference `MTT-C-YYMM-XXXXXX`; everything stored (inquiry, destinations, selections with price lines, price snapshot) in one transaction. Statuses: New Inquiry, Pending Review, Contacted, Quotation Sent, Confirmed, Cancelled, Completed, with a status machine (`src/lib/inquiry-status.ts`): an inquiry can never be confirmed before a quotation has been sent; cancelled and completed are final. Staff change status through `changeInquiryStatus()` (`src/server/admin/inquiries.ts`): server-side permission check, row lock, audit log, optional internal note. Only staff can confirm; sending an inquiry or opening WhatsApp never does.
- **Duplicate protection (three layers):** (1) idempotency key, so retries and double-clicks return the same reference; (2) the same customer cannot open the same trip twice while the first is still open: the choices are hashed (`plan_fingerprint`; contact details, name and discount code are not part of it, ordering is normalised) and a partial unique index in the database enforces it even under parallel requests; the friendly message deliberately does not reveal the existing reference; (3) honeypot and rate limits. Closing the first inquiry (cancelled, confirmed, completed) allows the same trip again.
- Errors are handled gracefully: field errors stay next to their fields, typed details are kept, the customer is sent back to the screen that needs fixing.

Database changes (migration `0004_pricing_adjustments_and_duplicate_guard.sql`, new in this delivery, with RLS and the `updated_at` trigger added by hand because 0001 only covered tables that existed then)
- New table `pricing_adjustments` with CHECK constraints (kind, calc, value shape, price groups, code only on discounts and in a safe format, valid dates), unique promo codes ignoring case.
- `custom_tour_inquiries.plan_fingerprint` and the partial unique index `cti_open_plan_uidx` (one open inquiry per customer per identical plan).
- Seed: two clearly labelled sample rules (`[SAMPLE] Peak season surcharge`, and discount code `SAMPLE5`); `db:purge-samples` removes them. No tax rate or fee is invented.
- A test found that my first version of the value CHECK let a percent rule with no percentage through (a NULL passes a CHECK). Fixed with explicit `is not null` tests before delivery, and verified by migrating an empty database from scratch.

Files
- New: `src/lib/pricing.ts`, `src/lib/inquiry-status.ts`, `src/db/schema/pricing.ts`, `drizzle/0004_pricing_adjustments_and_duplicate_guard.sql` (+ snapshot), `src/server/planner/adjustments.ts`, `src/server/admin/inquiries.ts`, `src/components/planner/live-estimate.tsx`, `tests/pricing.test.ts`.
- Modified: `src/lib/planner-estimate.ts`, `src/lib/planner.ts` (plan fingerprint text, WhatsApp discount line), `src/server/planner/trip.ts`, `src/app/(site)/plan-your-trip/actions.ts` (+ `estimateTripAction`, code argument), `src/components/planner/trip-planner.tsx`, `step-estimate.tsx`, `src/db/schema/index.ts`, `src/db/schema/inquiries.ts`, `src/db/seed/run.ts`, `src/db/seed/purge-samples.ts`, `tests/planner-server.test.ts`, `tests/planner-ui.test.tsx`, docs.

Tested (411 tests pass in total; 83 are new for this part)
- 42 engine tests (`pricing.test.ts`): rule selection (dates inclusive, currency, codes in any case, expired, blank), season day counting, every rule type, order of operations, discount cap, taxes after discounts, tax limited to some groups, rounding half up, nothing priced = nothing applied, overflow refused, a **500-case randomised invariant** (lines always add up exactly; nothing negative; discounts never exceed what is owed), quotation mapping, status machine (full reachability, final states, cannot confirm early), plan fingerprint (order-independent, sensitive to every choice), and the estimate with rules on a worked example (fee 40,000 + seasonal 225,000 − discount 150,000 + tax 498,400 = 3,613,400).
- 28 new database tests (`planner-server.test.ts`, real PostgreSQL): 15 constraint rejections, unique codes, RLS and trigger, sample rules, rules loaded active-only, promo codes absent from the browser payload, sample switch, fees/surcharge/discount/tax on a real trip (4,802,400), other-currency rule ignored, date-limited rules, discount codes (valid in any case, unknown, expired), stored totals and snapshot, invalid code saves nothing, no quotation created, duplicate protection (including punctuation in the phone number, **6 parallel submissions create exactly one inquiry**, closing allows again), and the status service (full life cycle with audit and note, skipping refused, final states, permission, not found, harmless repeats, **three simultaneous identical clicks make one change and one audit entry**).
- 13 new screen tests (`planner-ui.test.tsx`): live bar appears/updates/hides and never sends prices, rate-limit failure is harmless, estimate rows for fee/discount/tax (hand-checked), no extra sections without rules, code apply/refuse/remove/Enter key, code lost when the trip changes, code sent with the inquiry but never an amount, duplicate message shown with the form kept.
- Mutation checks: tax on the wrong base (7 tests failed), discount cap removed (1), proration removed (4), case-sensitive codes (4), rounding down (3), duplicate message removed (1), confirm straight from New Inquiry (2), **database duplicate index dropped (5)**. All caught; code restored.
- Production build, then real HTTP against it (28 checks, all passed): worked example with real rules came back as exactly 11,321,600 without a code and 10,789,160 with `SAMPLE5`; wrong code reported invalid without breaking; live estimate has no itinerary and rejects invalid plans; tampered totals ignored; submit stored the discounted total, a snapshot with the code, a fingerprint and no quotation; the same trip again refused without leaking the reference; a different customer accepted; invalid code refused and nothing saved; code guessing blocked after 20; the page HTML contains no promo code or rule. Test data removed afterwards.
- A fresh empty database migrates through all five migrations with RLS on every table. Lint and typecheck clean.

Known limits / assumptions to confirm
- **No admin screen yet** to create or edit pricing rules, codes or seasons: until Part 08 they are managed in the database (the sample rules show the shape). The status service and quotation mapping also have no screen yet.
- **No real browser** in the build environment, so no screenshots and no real-device check of the new estimate table, the discount box and the live bar (sticky on phones). Please look at them.
- Taxes are treated as added on top of the prices (not included in them) and are calculated on the amount after discounts. Tell me if your tax rules differ (for example hotel tax only on accommodation: that is supported through the rule's price groups).
- Discount codes have no usage limits or per-customer limits: control them with the active switch and valid dates. Add a usage counter if you want "first 50 customers only".
- Seasonal percent rules are prorated by trip days in the season, while fixed seasonal rules apply once; hotel nights, vehicle days and service rates keep following their own seasonal rates as in Part 06.
- The duplicate rule compares the choices (dates, travellers, hotel, rooms, vehicle, services) for the same customer by phone number. A customer who changes one thing is a different trip. The phone matching is the Part 05 behaviour (punctuation ignored; `0300…` and `+92 300…` are still different customers).
- The `quotations` workflow itself (drafting, editing, PDF, sending, WhatsApp share) is Part 08; Part 07 only guarantees the estimate and the final quotation never overwrite each other and share one engine.
- The booking inquiry required by Part 07 is the trip plan sent from `/plan-your-trip`. The Contact page still has no free-text message form (the Part 04 note expected one; it is not in the Part 07 specification, so it was not added). Say if you want it.
- Not tested against a real Supabase project or a deployed host. No email or admin notification of new inquiries (Part 10).

Next: Part 08 — Admin dashboard (rules, codes and seasons management, inquiry list with status changes and notes, quotation builder using this engine).

## Part 08 — Admin dashboard: IN PROGRESS
`/admin/dashboard` statistics added (group tour requests only); not run or typechecked. Management screens for destinations, hotels, vehicles, services, packages, tours, quotations and customers are pending.

`/admin/tours`: edit dates, price, seats, title; publish, feature, status, duplicate. Not run or typechecked. Check: `updateTourInput` (partial of fields with defaults) may reset tourType, currency and isFeatured on partial updates.

`/admin/destinations`: add, edit, publish, feature, soft delete (not run or typechecked; gallery and activities pending).

`/admin/hotels`: hotels, rooms, base nightly price in PKR (not run or typechecked). Seasonal rates, photos, availability dates still pending.

`/admin/vehicles` and `/admin/services`: add, edit, hide, delete with one base PKR rate each (not run or typechecked). Seasonal and route rates, images pending.

## Part 08 — Stage 3 (Quotation builder): DONE
Finished the screens and PDF on top of the existing calculator and service.
- **PDF** (`src/lib/quotation-pdf.ts`, `src/server/admin/quotation-pdf.ts`, route `GET /admin/quotations/[id]/pdf`): A4, multi-page, company header from Company Settings, grouped lines, percentage lines shown as "GST (16%)", subtotal/discount/tax/total, notes, validity, "not a confirmed booking" line, page numbers, DRAFT marking. Built only from stored numbers (never recalculated). Currency is written as a code (PKR 12,345), not a symbol. Every download is audited. Characters the standard fonts cannot draw (Urdu, Arabic, emoji) become "?" and never break the file (known limit, needs a custom font later).
- **Quotation list** `/admin/quotations`: search (quotation or inquiry reference, customer name), status filter, pagination.
- **Quotation editor** `/admin/quotations/[id]`: for a draft, editable lines (item, charge, discount, tax; amount or percentage for the last three), live totals using the same calculator as the server, per-line errors, valid-until date, customer notes, Save, Mark as sent (confirmation), Delete draft. Sharing and sending are blocked while there are unsaved changes. The server ignores browser totals and recalculates on save. A sent quotation is shown frozen, with PDF, WhatsApp, the customer's answer (accepted / declined / expired), and Create revision.
- **Inquiry page**: "Create quotation" (first), "Create revision", or "Continue draft quotation"; quotation statuses use one shared badge.
- Server actions in `src/app/admin/quotations/actions.ts` all go through the admin guard.
- Tests: 510 passing in one full run (was 490), typecheck clean, lint clean, production build clean. Real HTTP check on a production build: list, draft editor, frozen view, WhatsApp link, PDF download (valid PDF, no-store, audited), 401 without password, 404 for a bad id. PDF rendered to an image and checked by eye.
- Not tested: a real browser or phone (no screenshots of the editor), a real Supabase project.

## Part 08, Stage 4 — Management screens: DONE (tested)

Screens: `/admin/tours` (+ `[id]`, `new`), `/admin/bookings` (+ `[id]`, `export`), `/admin/destinations`, `/admin/hotels` (+ `[id]/rooms/[roomId]`), `/admin/vehicles`, `/admin/services` (each with `[id]` and `new`).
- Tours: list with status filters and search; edit with publish, feature, status changes, itinerary editor, photos, copy to a new date, delete. URL name is built from title and date when left empty.
- Group bookings: list (search, status, tour, dates, pagination), confirm and cancel, detail with notes and activity, CSV export (formula-injection safe, audited).
- Destinations (gallery, activities), hotels (photos, room types, base and seasonal nightly prices, availability switch), transportation (several rates per vehicle, price on request), services (base and seasonal prices).
- Every service function checks permission on the server and writes an audit log entry. Deletes are soft; a destination used by an upcoming tour or published package cannot be deleted.
- Bug fixed: `updateTourInput` no longer resets tour type, currency, included/excluded lists or "featured" on partial updates (regression test added).
- Tests: 552 passing in one full run (42 new). Typecheck and lint clean. Production build passes. All new pages return 200 on a running production server; 401 without the password.
- Limits: photos are links only (storage not connected); one room or service rate per season regardless of currency (Part 11); not viewed in a real browser or phone; old unguarded helpers in `src/server/destinations.ts` are no longer used by any screen.

## Part 08, Stage 5 — Packages, customers, dashboard, audit log: DONE (tested)

Screens: `/admin` (dashboard), `/admin/packages` (+ `[id]`, `new`), `/admin/customers` (+ `[id]`), `/admin/audit`.
- **Tour packages:** list with search; add and edit; publish and feature; ordered destination list (add, remove, move); day-by-day itinerary (limited to the package length); soft delete. A package cannot be published without a destination, a published package keeps at least one, its URL name is locked while published, its length cannot drop below its itinerary, and it cannot be deleted while upcoming tours use it. Starting price may be empty ("price on request").
- **Customers:** list with search (name, phone digits, email) and paging; detail with every custom inquiry, quotation and group booking, plus call, WhatsApp and email buttons. Read-only.
- **Dashboard:** new inquiries, waiting group requests, quotations awaiting an answer, upcoming tours, customers, accepted quotation value per currency, 6-month requests chart, inquiries by status, top requested destinations, next departures. Each block loads only if the role may read that area. Charts are plain HTML/CSS with a screen-reader table.
- **Audit log:** search, record type, date filters, paging, expandable change details. Needs `audit:read` (Super Admin only).
- All services check permissions on the server; changes are audited.
- Tests: 567 passing in one full run (15 new in `tests/admin-stage5.test.ts`). Typecheck and lint clean. Production build passes. Real HTTP on the production build: all new pages 200 with the password and 401 without; unknown ids show the not-found page.
- Limits: not viewed in a real browser or phone; dashboard figures include any sample records still in the database; customers cannot be edited or merged; package itinerary days cannot yet be linked to a destination from the screen.

## Part 08 status: COMPLETE
Foundation, Stages 1 to 5 are done. This replaces the "about 40%" and "Stage 3 about half" wording in the earlier status document. Next: Part 09 (real login, roles, Company Settings editor).

## Part 09, Stage 1 — Authentication: DONE (tested)

Done: `/admin/login`, `POST /admin/logout`, argon2id passwords, database sessions (only the token hash is stored; HTTP-only, SameSite=Lax cookie, Secure and `__Host-` in production; 8 hours idle, 7 days maximum), protection of every admin page, route and action by the signed-in user's role permissions, login rate limits (per 15 minutes: 5 per address and account, 20 per address, 30 per account), login/logout/failed-login audit entries, and `npm run admin:create` for the first Super Admin. The shared `ADMIN_PASSWORD` guard is removed. No database migration was needed.

Upgrading: `npm install`, delete `ADMIN_PASSWORD`, then `npm run admin:create`.

Tested: 578 tests pass (old shared-password tests replaced by `tests/auth.test.ts`); typecheck, lint and production build clean; setup command run in a real terminal; headless Chromium against the production server (sign-in, wrong password, all main admin pages, saving a record, session ending mid-edit, sign-out, back button, old cookie, rate limit). Not tested: real phone, real Supabase project, deployed host.

Remaining in Part 09: password reset and change password (with its rate limit), user management, role restrictions in the screens (menu still lists every area; a role without access gets the error page; Booking Staff are not yet limited to assigned inquiries), Company Settings editor.

## Part 09, Stage 2 — Staff accounts and passwords: DONE (tested)

Done: `/admin/users` (Super Admin only: add, edit, change role, deactivate, reactivate), one-time password links (24 hours, only the hash stored, token kept after `#`), `/admin/reset-password`, `/admin/account` (change own password, signs out other devices), `npm run admin:reset-link` for a locked-out Super Admin (1 hour), menu shows only the areas the role can read, audit entries for all of these. Nobody can demote or deactivate themselves; accounts are never deleted. No database migration.

Assumption to confirm: resets are done with Super Admin-issued links until email arrives (Part 10), so there is no "forgot password" button on the login page.

Tested: 593 tests (15 new in `tests/users-admin.test.ts`), typecheck, lint, production build, headless Chromium journey with two users (including the emergency command). Not tested: real phone, real Supabase project, deployed host.

Remaining in Part 09 (Stage 3): assigning inquiries and bookings to staff and limiting Booking Staff to their own (today they see all of them), hiding edit buttons a role cannot use (they are refused on the server), a friendly "no access" page (today the general error page), Company Settings editor.

## Part 09, Stage 3 — Access rules and Company Settings: DONE (tested). Part 09 complete.

Done: Managers and Super Admins assign inquiries and group bookings to staff and can filter by Me / Nobody yet. Booking Staff (anyone without `bookings:assign`) see and change only assigned work, in lists, detail pages, quotations, PDFs, exports, customers and dashboard figures. Screens are view-only where the role cannot write; areas it cannot read show a "no access" page. `/admin/settings` edits company details, contact details, website text, social links, the "almost full" threshold and logo, favicon and homepage photo (by link); only a Super Admin can save. `/favicon.ico` now redirects to the configured icon (built-in file moved to `public/default-favicon.ico`).

Behaviour change: after deploying, Booking Staff see nothing until work is assigned to them. New website inquiries and bookings start unassigned.

Not editable: theme colours (the site does not read them) and default currency (affects pricing).

Tested: 601 tests (`tests/access-scope.test.ts` new; some older tests now use a role that may see all records), typecheck, lint, production build, headless Chromium with a Super Admin and a Booking Staff account, including every admin page as both. The Manager role is covered by automated tests only. Not tested: real phone, real Supabase project, deployed host.

## Part 10 — WhatsApp and customer notifications: DONE (tested)

Implemented
- **WhatsApp click-to-chat** built from one set of pure message builders, using the number from Company Settings. Custom trip inquiry (before sending, and as a quotation request once it has a reference), group seat request (after reserving, built from the stored booking), tour question, package quotation request, and staff-to-customer templates on the inquiry and booking pages ("We received your request", "Ask for more details", and "Booking confirmed" only after the record is really confirmed). Messages carry name, reference, tour, destinations, dates, travellers, hotels, transport, services, estimated price (labelled not final) and special requirements. Text is cleaned (control and bidirectional characters, broken emoji that would crash encoding), free text is flattened to one line so it cannot fake extra lines, and long messages are shortened to 3,000 encoded characters while keeping the closing line. Opening a link changes nothing.
- **E-mail, prepared and working but off by default.** Configured only by environment variables (`docs/ENVIRONMENT_VARIABLES.md`) plus three Company Settings fields (on/off, where team alerts go, customer receipts). No address is invented. Staff alert and customer receipt for new inquiries and seat requests go through a database outbox written in the same transaction as the request; retry with back-off; one worker per message; scheduled route `/api/notifications/process` protected by `CRON_SECRET`; Super Admin screen `/admin/notifications` (status, log, test e-mail, retry).
- Templates escape all customer text in HTML and strip line breaks from subjects.

Database changes (migration `0007_notification_outbox.sql`): `notifications.attempts`, `notifications.next_attempt_at`, unique index per event/template/recipient, due-message index; `company_settings.email_notifications_enabled` (default false), `staff_notification_email`, `customer_email_confirmations` (default true).

Files: new `src/lib/whatsapp-messages.ts`, `email-templates.ts`, `request-summary.ts`, `src/server/notifications/{config,outbox,dispatch}.ts`, `src/server/admin/notifications-admin.ts`, `src/app/admin/notifications/*`, `src/app/api/notifications/process/route.ts`, `src/components/admin/{staff-whatsapp,test-email-button}.tsx`, tests `whatsapp-messages.test.ts`, `notifications.test.ts`. Changed: `whatsapp.ts`, `planner.ts`, `trip.ts`, `reservations.ts` (result now carries stored details), both public actions, reserve form, trip planner, package and tour pages, contact actions, admin inquiry and booking pages, settings (service, fields, page), permissions sections, admin nav, schema, env, `.env.example`, docs. New dependency `nodemailer` (dev: `smtp-server` and type packages).

Tested: 636 tests pass (601 before, 35 new). Real PostgreSQL: queuing on/off, fallbacks, duplicate protection, a failing queue does not lose the request (checked by breaking the trigger), back-off and give-up, credentials never stored, three parallel workers send each message once. A real SMTP server (login, headers, escaped HTML, wrong password). Mutation checks (queue failure handling, "confirmed" template gating) were caught. Lint and typecheck clean. Production build passes (it caught a route setting this project's cache mode forbids; fixed). Against the running production build: admin page and settings (signed in 200, signed out redirected), secured route (401/401/200), and 3 real e-mails delivered to a local SMTP server; WhatsApp links on package, tour and admin pages decoded and correct; inquiry status unchanged.

Known limits
- **Not tested** with a real e-mail provider (Gmail, SendGrid, your host), a real phone, or a deployed host. In a real browser the new admin screen has not been looked at. Please send yourself a test e-mail from `/admin/notifications` once the variables are set.
- `after()` sending is best effort; the scheduled route is what guarantees retries. Without a scheduler, failed sends wait until someone presses "Send waiting messages now".
- No automatic WhatsApp sending (needs the WhatsApp Business API and a business verification). Staff press send themselves.
- Customers are not e-mailed when staff change a status or send a quotation, and there is no "forgot password" e-mail yet: password resets stay Super Admin links.
- The e-mail log keeps full message data (names, phones) in the database indefinitely; add a clean-up if you want retention limits.
- E-mails are English only.

Next: Part 11, international expansion.

## Part 11, Stage 1 — International switch: DONE (tested)

Done: Super Admin switch in Company Settings; countries screen (`/admin/settings/countries`); one visibility rule (`src/server/public/visibility.ts`) applied to destinations, tours, packages, planner, reservations, 404 checks and sitemap; `/international` page and header link while on. A package with any hidden destination is hidden whole. Disabling a country hides it even while the switch is on. No database migration.

Tested: 605 tests (`tests/international.test.ts` new), typecheck, lint, production build, headless Chromium on/off journey. Not tested: real phone, real Supabase project, deployed host.

Remaining in Part 11: currencies and exchange rates (only PKR is active; prices in other currencies are not supported yet), one rate per room or service per season regardless of currency (needs a migration), phone numbers written with 0 or +92 counted as different customers, regions and cities for new countries, footer link to International Tours.

## Part 11, Stage 2 — DONE (tested). Part 11 complete.

Done: currencies (add, switch on/off; 2-decimal only) and dated exchange rates (`/admin/settings/currencies`), guide price in the home currency on foreign-priced tour pages and `/international` (never used for charging), price filter no longer compares different currencies, one room/service rate per season per currency (migration 0007), phone numbers stored in one international form (migration 0008; duplicates that already exist are left, not merged), regions and cities with departure-city switch, departure cities follow the international switch, footer link.

Limits: the trip planner still prices only in the home currency; a local number without a country code is assumed to be Pakistani; regions and cities can be added but not renamed or deleted; guide prices are not shown on tour cards or package pages.

Tested: 611 tests (`tests/part11.test.ts` new), typecheck, lint, production build, headless Chromium. Not tested: real phone, real Supabase project, deployed host.

## Status: Parts 01 to 11 complete in one project

Part 10 (WhatsApp and e-mail notifications) was built after the Part 11 project had already been started with Part 10 skipped, so the two were merged. Where an older note above says e-mail or admin alerts are "not there yet (Part 10)", that was true when it was written and is now superseded by the Part 10 section.

Merge details: the Part 10 migration is `0009_notification_outbox.sql` (after Part 11's `0007_rates_per_currency` and `0008_phone_normalization`); the Company Settings page shows both the international switch and the new e-mail fields; the progress notes keep both parts. All ten migrations were applied to an empty database to confirm they run in order.

Tested after the merge: 646 tests pass (611 from Part 11 plus 35 for Part 10), lint and typecheck clean, production build passes, pages return 200 on the running build, the secured queue route answers correctly (401 without the secret, 200 with it). The full headless-browser journeys from earlier parts were not re-run on the merged build; the live e-mail delivery check was done on the Part 10 build before the merge.

Next: Part 12, quality assurance, deployment and launch (security review, real-device and responsive testing, performance, production hosting, backups, DEPLOYMENT_GUIDE.md).

## Part 12 — QA and launch preparation: DONE locally; deployment PENDING
Fixed: no admin screens for FAQs, testimonials, policies and homepage points (added `/admin/content`); phone-digit matching made searches by reference return extra rows; admin pages scrolled sideways on phone and tablet; five public pages had no h1; security headers were missing.
Files: new `src/server/admin/content-admin.ts`, `src/lib/content-blocks.ts`, `src/app/admin/content/*`, `tests/content-admin.test.ts`; changed `next.config.ts`, admin layout and nav, admin sections, table, section heading, five public pages, three admin search services, deployment guide. No database changes.
Tested: unit/database tests, typecheck, lint, production build; headless Chromium at 360, 768 and 1366 px (public and admin pages, admin sign-in, publish policy and FAQ, seat reservation); signed-out access to admin pages and exports.
Known issues: no image upload (links only); theme colours not editable; no script-src CSP; no image resizing; npm audit warnings to review.
Remaining: Supabase, hosting, domain, backup restore test, real devices, real e-mail provider, real content.
