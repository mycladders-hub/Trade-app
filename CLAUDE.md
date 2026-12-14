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
