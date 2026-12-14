# TradeBase: notes for Claude

Multi-business SaaS for trade crews (first customer: MyCladders, a roofing business in
Brisbane). Next.js 16 App Router + React 19, Drizzle ORM on Postgres (embedded PGlite
in dev), plain CSS in `src/app/globals.css`.

Rules:
- Every table has `org_id`. Every query and server action must filter by the session's
  org (`requireOffice()` / `requireCrew()` / `requireAdmin()` from `src/lib/auth.ts`).
- Files with `"use server"` export only actions; every export is callable from a browser.
  Put plain data helpers in `src/server/queries.ts`.
- Hours are always derived from `time_events` with `summariseDay` in `src/lib/hours.ts`;
  never store totals.
- Dates for work days are local to the org's timezone (`localDate`, `zonedToUtc`).
- Secrets (API keys, OAuth tokens) are stored with `encrypt()` from `src/lib/secret.ts`.
- Schema change: edit `src/db/schema.ts`, then `npm run db:generate -- --name <what>`.
- Check with `npm run typecheck` and `npm run build`.
- Users are tradies on phones: short plain words, big buttons.

## The current MyCladders clock-on app must keep working

MyCladders runs on the existing clock-on app (a Claude artifact reading and writing the
"MyCladders Timesheet Log" Google Sheet). It stays live until the owner says otherwise.
TradeBase is built alongside it and must never affect it:
- Never write to, edit, re-share or delete that Google Sheet, its Drive photos, or the
  artifact. Reading is fine. TradeBase code has no Google Sheets/Drive access.
- Migration is copy-only: the importer reads CSV downloads, never the live sheet.
- Never send timesheets to MyCladders' real Xero, or change ServiceM8, while the old app
  is the system of record. Use a Xero demo company for testing.
- Don't point crew at TradeBase until the owner switches over.
