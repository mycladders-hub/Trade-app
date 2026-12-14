# Roadmap

Order is: make MyCladders run on it fully, then add what other trades will pay for.
Each module is a set of tables in `src/db/schema.ts` (with `org_id`), pages under
`src/app/app/<module>`, and server actions in `src/server/`.

## Phase 1: Clock-on replaces the Google Sheet ✅ (this build)
Crew app, GPS, SWMS sign-off, timesheets, approvals, schedule, requests, alerts,
Xero Payroll push, ServiceM8 job import, AI SWMS drafting, Sheets importer.

## Phase 2: Run MyCladders on it (next month)
- [ ] Alert emails/SMS to the office (late, off site, no clock-off by 6pm)
- [ ] Auto clock-off reminder push notification
- [x] Incident reports from the crew app (photo, GPS, office follow-up, WHSQ notified flag)
- [ ] Toolbox talks and inductions with sign-off
- [x] Licences and tickets per person (white card, working at heights) with expiry alerts
- [ ] Overtime and award rules (ordinary vs time-and-a-half vs double) before the Xero push
- [ ] Job costing: hours × pay rate per job, against the quote

## Phase 3: Quoting and estimating
- [ ] Price book: materials, labour rates, margins
- [ ] Quote builder with sections and options, PDF, client accept online
- [ ] Takeoffs: upload roof plans, Claude reads the PDF and measures roof areas,
      ridges, valleys, gutters and downpipes; office checks and adjusts
- [ ] Quote → job when accepted (and push to ServiceM8/Xero)

## Phase 4: Accounts payable
- [ ] Purchase orders to suppliers from the job
- [ ] Supplier bills: forward the email, Claude reads the invoice, matches it to the PO
      and job, sends it to Xero as a draft bill
- [ ] Actual vs quoted cost per job

## Phase 5: Projects and HR
- [ ] Project stages, variations, site diary with photos, client updates
- [ ] HR: onboarding packs, contracts, leave balances (from Xero), performance notes
- [ ] Payroll inside the app for businesses not on Xero (bigger job: STP Phase 2)

## Phase 6: Sell it
- [ ] Stripe billing, plans, trial lock-out
- [ ] Onboarding wizard (import jobs, add crew, upload SWMS)
- [ ] Per-business branding on the crew app
- [ ] Assistant: "who worked on 4590 last week?", "draft a variation for…", using Claude
      with tools over the business's own data
- [ ] Native app wrapper (Capacitor) for background GPS and push notifications
