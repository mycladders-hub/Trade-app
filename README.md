# TradeBase

Run a trade crew from one app: GPS clock-on, SWMS sign-off, timesheets → Xero Payroll,
scheduling, leave requests, and Claude AI on each business's own API key.

Built first for MyCladders, and multi-business from day one so it can be sold to
other trades as a monthly subscription.

## What works today

**Crew app** (`/c/<company-code>` on any phone, add to home screen)
- Pick your name, enter PIN (4–8 digits; 5 wrong tries locks for 5 minutes)
- Clock on / smoko / back to work / switch job / clock off
- GPS distance from the job on every tap. Off site → must give a reason → office alert
- Late check against the booked start time → office alert
- Must read and sign the job's SWMS before the first clock-on (re-sign when it changes)
- Optional site photo on clock-on; clock-off asks blow-off / clean-up (+ photo)
- Sick, annual leave, early finish and late start requests
- Report an incident, near miss or hazard (with photo and GPS)
- Add your own licences and tickets with a photo of the card

**Office** (`/app`)
- Today: who's on, who's booked but not on, hours so far, alerts
- Timesheets: week grid, per-day detail with map links and photos, add missed taps
  (marked "entered by office"), approve, CSV export of approved hours by job
- Schedule: book one or more crew on a job for 1–14 days; approved leave shows on the grid
- Requests: approve / decline
- Jobs: add by hand (paste a Google Maps link for the GPS point) or import from ServiceM8
- Crew: roles (owner, admin, supervisor, crew), PINs, office logins, pay rates
- SWMS: business default → per work type → per job. Claude drafts from job details + site notes
- Incidents: open / investigating / closed, investigation notes, "notified to WHSQ" record
- Tickets: everyone's licences with expiry dates; expired or due within 30 days shows on Today
- Settings: geofence radius, late grace, SWMS/photo rules, timezone, Anthropic key, integrations

**Integrations**
- Xero Payroll AU: OAuth connect, match people to employees, send approved hours as
  draft timesheets for a pay period
- ServiceM8: API key, import open quotes and work orders as jobs
- Claude: each business pastes its own Anthropic API key (stored encrypted)

## Run it locally

Needs Node 22+.

```bash
npm install
cp .env.example .env.local    # then set APP_SECRET to a long random string
npm run db:seed               # optional demo business
npm run dev                   # http://localhost:3000
```

Demo logins after seeding: office `demo@example.com` / `demo-password-123`,
crew at `http://localhost:3000/c/demo` with PIN `1234`.

In development the database is an embedded Postgres (PGlite) in `./.data`, created
and migrated automatically. Only one process can open it at a time, so stop
`npm run dev` before running the seed or import scripts.

## Moving MyCladders off the Google Sheet

1. Open the "MyCladders Timesheet Log" sheet. For each tab (Crew, Jobs, Schedule, Log,
   Requests, SWMS) use File → Download → CSV, and save them in one folder named
   after the tab: `Crew.csv`, `Jobs.csv`, …
2. Run:
   ```bash
   npm run import:sheets -- --dir ./sheets-export --org-name "MyCladders" --slug mycladders \
     --owner-name "Kenny" --owner-email <your email> --owner-password '<long password>'
   ```
3. Crew then log in at `/c/mycladders` with their existing PINs.

The importer is safe to run again (it matches people by name, jobs by number, taps by
Log ID). Timestamps are read as Brisbane time. Old photo links stay pointing at Google
Drive, kept in each tap's notes. Everyone signs the SWMS once in the new app.

Delete the CSV folder afterwards: `Crew.csv` contains PINs.

## Deploying

Any Node host works (Render, Railway, Fly.io, a VPS). Vercel works too once photo
storage is moved to S3/R2 (see `src/lib/storage.ts`).

1. Create a Postgres database (Neon or Supabase have free tiers) and set `DATABASE_URL`.
2. Set `APP_SECRET` (e.g. `openssl rand -hex 32`) and `APP_URL` (your https address).
3. `npm run db:migrate && npm run build && npm start`
4. Xero: create an app at developer.xero.com with redirect URI
   `<APP_URL>/api/integrations/xero/callback`, then set `XERO_CLIENT_ID` and `XERO_CLIENT_SECRET`.
   New Xero apps may need granular scopes; override with `XERO_SCOPES` if Xero asks.

Keep `APP_SECRET` the same once set: it signs logins and encrypts stored keys.

## Code map

```
src/db/schema.ts          All tables. Every row has org_id (one business).
src/db/index.ts           Postgres (DATABASE_URL) or embedded PGlite
src/lib/hours.ts          Taps → worked minutes per job, breaks, open shifts
src/lib/geo.ts            Distance and on-site check
src/lib/auth.ts           Signed session cookie, role checks
src/lib/ai.ts             Claude client (per-business key) + SWMS prompt
src/lib/xero.ts           Xero OAuth + Payroll AU
src/lib/servicem8.ts      ServiceM8 job import
src/server/*-actions.ts   Server actions (every one checks the session and org)
src/app/c/[slug]          Crew PIN login
src/app/crew              Crew clock-on app
src/app/app/*             Office pages
scripts/                  migrate, seed, import from Google Sheets
drizzle/                  SQL migrations (npm run db:generate after schema changes)
```

## Before charging other businesses

- [ ] Billing: Stripe Checkout + webhook to set `plan` / `subscription_status`, and lock
      the office (not the crew clock) when a trial ends
- [ ] Email: password reset, alert emails (Resend or Postmark)
- [ ] Photo storage on S3/R2 instead of local disk
- [ ] PIN throttling in Redis if running more than one server
- [ ] Privacy policy and terms (GPS + photos of workers are personal information)
- [ ] Test Xero push against a real pay calendar
- [ ] Error monitoring (Sentry) and daily database backups

See `ROADMAP.md` for the modules after clock-on.
