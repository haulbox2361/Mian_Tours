# Mian Tours & Travels — Project Overview

Commercial tourism platform for Pakistan (international-ready).

Two separate booking systems:
1. **Scheduled group tours**: fixed dates, price per person, seat capacity.
2. **Customized private tours**: customer-built trips, server-calculated estimates, admin quotations.

Shared: customers, destinations, hotels, vehicles, services, media, audit logs, company settings.

Customer website: Home, Destinations, Upcoming Tours, Tour Packages, Plan Your Trip, About, Contact, booking inquiry.
Admin (`/admin`): dashboard and full management of all business data, roles (Super Admin, Manager, Booking Staff).

Design: Apple-inspired, bright, minimal, premium. Stack: Next.js, React, TypeScript, Tailwind, PostgreSQL (Supabase).

Business rules that apply to all phases are in the master instructions; see `ARCHITECTURE.md` for decisions and assumptions.

## Local setup

```bash
npm install
cp .env.example .env.local        # set DATABASE_URL
npm run db:migrate                # apply migrations
npm run db:seed                   # reference data + labelled sample data
npm run dev
npm test                          # needs a *_test database, see ENVIRONMENT_VARIABLES.md
```
