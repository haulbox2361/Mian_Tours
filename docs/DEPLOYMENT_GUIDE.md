# Deployment Guide

Target: Vercel (app) + Supabase (PostgreSQL, Storage). Requires Node.js 22.

**Not yet verified on real Supabase, Vercel or a domain.** Migrations, build, tests and browser checks were run against local PostgreSQL 16.

## 1. Database
1. Create a Supabase project (choose the region nearest your customers).
2. Copy the connection strings. Use the **direct** (or session pooler) string to run migrations, and the **transaction pooler** string for the app on Vercel.
3. From your computer, with `DATABASE_URL` set to the migration string:
   `npm ci && npm run db:migrate && npm run db:seed:reference`
   Do **not** run `db:seed` in production (sample data).

## 2. App
1. Import the project into Vercel.
2. Environment variables (see `ENVIRONMENT_VARIABLES.md`): `DATABASE_URL`, `NEXT_PUBLIC_SITE_URL` (your https domain, set **before** building). Optional: `EMAIL_PROVIDER`, `SMTP_*`, `EMAIL_FROM_*`, `CRON_SECRET`.
3. Deploy, then open `/api/health` (expect 200).
4. If e-mail is on, schedule a call to `/api/notifications/process` every few minutes with the `CRON_SECRET` (see `API_DOCUMENTATION.md` for the header). Vercel's free plan limits cron frequency; an external scheduler also works.

## 3. Domain
Add the domain in Vercel (Settings > Domains), create the DNS records it shows, wait for HTTPS, then set `NEXT_PUBLIC_SITE_URL` and redeploy. The app sends HSTS, so serve it over HTTPS only.

## 4. First administrator
In your own terminal, pointing at the production database: `npm run admin:create`. It refuses to run twice.
Locked out: `npm run admin:reset-link -- email` (link lasts 1 hour).
The per-IP login limit trusts `x-forwarded-for`; Vercel sets it. On another host, make the proxy overwrite it.

## 5. Images
There is no file upload yet. In Supabase Storage create a **public** bucket, upload a photo, copy its public URL and paste it into the admin image field. Resize to about 1600 px wide and under 300 KB first (the site does not resize images). Upload only photos you have the right to use.

## 6. Content before launch
- Company Settings: phone, WhatsApp, e-mail, address, hours, social links, About text, homepage photo, logo.
- Website content: Privacy Policy, Terms, Cancellation Policy, Why choose us, How it works, FAQs, real testimonials.
- Real destinations, hotels, vehicles, services, prices, pricing rules and tours.
- Remove samples: `npm run db:purge-samples`, then check the site for any `[SAMPLE]` text.
- Check `/sitemap.xml` and `/robots.txt`; submit the sitemap to Google Search Console.

## 7. Backups
- Use a Supabase plan with automatic daily backups, or schedule `pg_dump --format=custom "$DATABASE_URL" > mian-YYYY-MM-DD.dump` and keep copies off the server.
- Always back up before `npm run db:migrate`.
- Test a restore into an empty project (`pg_restore --no-owner -d "$NEW_URL" file.dump`) before launch and every few months.
- Keep original photos separately: database backups do not include Storage files.

## 8. After deploying
On a real phone: browse, plan a trip, reserve a seat, open WhatsApp, sign in to admin, confirm the booking, download a quotation PDF, send a test e-mail. Then delete the test records.
