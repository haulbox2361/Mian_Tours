# Environment variables

Set these in `.env.local` for development and in your host's settings for production. Server-only values must never be prefixed `NEXT_PUBLIC_` and never committed.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (server only). |
| `NEXT_PUBLIC_SITE_URL` | recommended | Public address: sitemap, canonical URLs, and the "Open in admin" link in staff e-mails. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | later | Image storage (not used yet). |

## E-mail (Part 10), all optional

E-mail is off until **both** the server variables below and the switch in Admin > Company settings are set. Credentials live only here, never in the database.

| Variable | Purpose |
|---|---|
| `EMAIL_PROVIDER` | `smtp` or `none` (default `none`). |
| `SMTP_HOST`, `SMTP_PORT` | Mail server. Port defaults to 587. |
| `SMTP_SECURE` | `true` for implicit TLS. Default: on only for port 465. |
| `SMTP_REQUIRE_TLS` | Force STARTTLS. Default: on for port 587. |
| `SMTP_USER`, `SMTP_PASSWORD` | Login, if the provider needs one (both or neither). |
| `EMAIL_FROM_ADDRESS` | Sender address. Must be one your provider allows (usually a verified domain). Required. |
| `EMAIL_FROM_NAME` | Optional display name. |
| `CRON_SECRET` | 24+ characters. Enables `GET/POST /api/notifications/process` (see API docs). Without it the route returns 404. |

A half-filled setup never stops the website: `/admin/notifications` lists exactly which variable names are missing (never their values), and queued messages are marked "skipped" with that reason.
