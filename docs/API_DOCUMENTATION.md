# API Documentation

Status after Part 02. Mutations are server actions / server-side modules (added with their UI in later phases); no unauthenticated write endpoint exists.

## `GET /api/health`
Liveness and database check.
- `200 {"status":"ok","database":"up"}`
- `503 {"status":"error","database":"down"}` (no internal details; error is logged server-side)
- `Cache-Control: no-store`

## Server modules (not HTTP endpoints)
`src/server/destinations.ts`: `listDestinations`, `getDestinationBySlug`, `createDestination`, `updateDestination`, `deleteDestination` (soft delete). Input validated with Zod; failures throw `AppError` (`VALIDATION`, `CONFLICT`, `NOT_FOUND`). Callers must authorise before use (admin auth arrives in Part 09).

Shared conventions: `ActionResult<T>` = `{ok:true,data}` or `{ok:false,error,code,fieldErrors?}`; unexpected errors are logged and returned as a generic message (`toResult`).

## Public routes (Part 04)
| Route | Content |
|---|---|
| `/` | Homepage (11 sections) |
| `/destinations`, `/destinations/[slug]` | Destination list and detail |
| `/tours`, `/tours/[slug]` | Upcoming tours (draft, cancelled, completed, past and unpublished excluded) |
| `/packages`, `/packages/[slug]` | Tour packages |
| `/plan-your-trip`, `/about`, `/contact` | Static-purpose pages driven by Company Settings |
| `/legal/[slug]` | `privacy-policy`, `terms`, `cancellation-policy`; 404 unless published with content |
| `/sitemap.xml`, `/robots.txt` | Generated from live data |
| `/api/health` | See above |

`src/proxy.ts` returns HTTP 404 for unknown `/destinations|tours|packages|legal/[slug]` before streaming starts (fails open on errors).

## Public data modules (`src/server/public`)
`settings` (site settings, feature flags, sample switch), `content` (blocks, FAQs, testimonials, legal), `destinations`, `tours` (`UPCOMING_STATUSES`, `tourVisible`), `packages`, `exists` (404 check), `sitemap-data`. All reads are per request; visibility conditions are exported and shared with the 404 check.

## Tours and reservations (Part 05)

`/tours` query parameters (all optional, invalid values ignored): `destination` (slug), `city` (uuid), `from`, `to` (YYYY-MM-DD), `maxPrice` (major units), `duration` (`1-3`, `4-7`, `8+`), `type` (`group|family|adventure|honeymoon|corporate|religious|other`).

Reservation form: server action `reserveSeatAction` in `src/app/(site)/tours/[slug]/actions.ts` (works without JavaScript). Fields: `tourSlug`, `idempotencyKey` (uuid), `fullName`, `phone`, `whatsappNumber?`, `email?`, `adults`, `children`, `specialRequirements?`, honeypot `website` (must stay empty). Responses: success with reference, or error with per-field messages. Limits: 8 requests / 10 minutes / IP.

Admin services (permission-checked, audit-logged; called by the dashboard in Part 08 with an `Actor` built from the login session in Part 09):
- Tours (`src/server/admin/tours.ts`): `createTour`, `updateTour`, `setTourPublished`, `setTourFeatured`, `setTourStatus`, `duplicateTour`, `deleteTour`, `replaceItinerary`, `addTourImage`, `removeTourImage`, `reorderTourImages`, `listToursAdmin`.
- Bookings (`src/server/admin/bookings.ts`): `changeBookingStatus` (the only way seats are taken or released), `listTourBookings`, `getBookingByReference`, `addBookingNote`.
- Permissions used: `tours:read|write|delete`, `bookings:read|update`, `notes:write`.

Booking statuses: `pending -> contacted -> confirmed -> completed`; `cancelled` from pending, contacted or confirmed; `cancelled` and `completed` are final.

## Custom tour planner (Part 06)

Page: `/plan-your-trip`. Server actions in `src/app/(site)/plan-your-trip/actions.ts` (called from the planner component; there is no public HTTP API):

- `previewTripAction(plan, code?)` returns `{ itinerary, estimate }`. Nothing is saved. `code` is an optional discount code; an unusable code does not fail the call, `estimate.codeStatus` says `none`, `applied` or `invalid`. Limits: 60 calls / 10 minutes / IP, and 20 calls that carry a code.
- `estimateTripAction(plan, code?)` returns only the `estimate`, for the live price while the customer is choosing. Limit: 240 calls / 10 minutes / IP.
- `submitTripAction({ plan, fullName, phone, whatsappNumber?, email?, specialRequirements?, discountCode?, idempotencyKey, website })` saves a new inquiry and returns `{ reference, estimatedTotalMinor | null, currencyCode, duplicate }`. `website` is a honeypot and must be empty. Limit: 8 calls / 10 minutes / IP. The same `idempotencyKey` always returns the same reference. An invalid `discountCode` is refused (`fieldErrors.discountCode`). If the same customer (by phone) already has an OPEN inquiry for an identical trip the call fails with `code: "CONFLICT"` and a message that does not reveal the existing reference.

`plan` = `{ departureCity (city id), departureDate, returnDate (YYYY-MM-DD), adults, children, stops: [{ destinationId, nights }] (in visiting order, nights add up to the trip's nights), stays: [{ destinationId, hotelId, rooms: [{ roomTypeId, quantity }] }], vehicle: { vehicleId, pricingModel: per_day|per_trip|per_km|custom_quote, count } | null, services: [{ serviceId, quantity }] }`. Only ids and quantities are read; any price sent is ignored.

Errors: `{ ok: false, error, code, fieldErrors }`. For plan problems `fieldErrors` is keyed by `stops`, `trip.*`, `stays.<destinationId>`, `vehicle`, `services.<serviceId>` and `_step` (screen number 1-5 to return to). Contact problems are keyed by field name.

Server modules: `loadPlannerCatalog()` (`src/server/planner/catalog.ts`); `previewTrip()`, `submitTripInquiry()`, `checkPlan()` (`src/server/planner/trip.ts`).

`estimate` (always an estimate, never a quotation): `{ priceKind: "estimate", currency, travellers, nights, days, lines[], subtotals{accommodation,transport,meals,services}, baseSubtotalMinor, charges[], discounts[], taxes[], chargesMinor, discountMinor, taxMinor, codeStatus, grandTotalMinor, perPersonMinor | null, hasQuoteItems, quoteNotes[], disclaimer }`. Each of `charges`, `discounts` and `taxes` is `{ id, name, kind, amountMinor (positive), basis, fromCode }`; all amounts are integer minor units in one currency.

Staff service (no screen yet, Part 08): `changeInquiryStatus(actor, inquiryId, to, { note? })` in `src/server/admin/inquiries.ts`; needs `bookings:update`; statuses `new_inquiry`, `pending_review`, `contacted`, `quotation_sent`, `confirmed`, `cancelled`, `completed`; refused moves return `CONFLICT`.



## WhatsApp and e-mail notifications (Part 10)

**WhatsApp (click-to-chat only).** Links are `https://wa.me/<number>?text=<encoded message>`; the number is the one in Company Settings, and nothing is sent or saved by opening a link. Pure builders in `src/lib/whatsapp.ts` (number normalising, text cleaning, length fitting) and `src/lib/whatsapp-messages.ts`:
`buildCustomTripMessage(data, "inquiry" | "quotation_request")`, `buildGroupBookingMessage`, `buildTourQuestionMessage`, `buildPackageQuotationMessage`, and the staff templates `buildStaffMessage("received" | "need_details" | "confirmed")`. `availableStaffTemplates(status)` offers "confirmed" only for a record whose status is already confirmed. Messages are limited to 3,000 encoded characters; longer ones drop their lowest-priority lines and keep the closing line. Automatic WhatsApp sending (WhatsApp Business API) is not implemented.

**E-mail outbox.** New custom inquiries and group seat requests call `queueNewRequestEmails()` (`src/server/notifications/outbox.ts`) inside the same database transaction. Nothing is queued while "Send e-mail notifications" is off. Per request: one staff alert (to "Send new-request alerts to", else the business e-mail) and, if the customer gave an address and receipts are on, one receipt. Failures here are rolled back on their own savepoint and never lose the request. A unique index on (channel, template, record, recipient) makes double queuing impossible. Rows live in `notifications` (`status` pending, sent, failed, skipped; `attempts`; `next_attempt_at`).

`dispatchPendingEmails()` (`src/server/notifications/dispatch.ts`) claims due rows with `FOR UPDATE SKIP LOCKED`, sends through SMTP (nodemailer), retries failures after 2, 8, 18 and 32 minutes, and marks a message failed after 5 attempts. Not configured: marked skipped with the reason. Stored errors have credentials removed. It runs best-effort right after a submission (`after()`), from the admin "Send waiting messages now" button, and from the scheduled route below.

**`GET` or `POST /api/notifications/process`**: `Authorization: Bearer <CRON_SECRET>`. 404 when no valid secret is configured, 401 on a wrong or missing token, otherwise `200 {"ok":true,"claimed","sent","retrying","failed","skipped"}`. Not cached. Schedule it every 5 to 15 minutes.

**Admin** `/admin/notifications` (Super Admin; permissions `notifications:read` / `notifications:write`): delivery status, message log with status filter, "Send a test e-mail to me", "Send waiting messages now", "Retry" for failed or skipped messages. All actions are audited. Recipients are masked in the list.

## Website content (admin)
`/admin/content`: server actions guarded by `content:read` / `content:write` (Super Admin, Manager).
