import "server-only";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { summariseDay, type DaySummary } from "@/lib/hours";

/** Every person's day summaries between two dates (inclusive). Key: `${userId}|${date}`. */
export async function daySummaries(orgId: string, from: string, to: string) {
  const db = await getDb();
  const events = await db
    .select()
    .from(schema.timeEvents)
    .where(and(eq(schema.timeEvents.orgId, orgId), gte(schema.timeEvents.workDate, from), lte(schema.timeEvents.workDate, to)))
    .orderBy(asc(schema.timeEvents.at));
  const grouped = new Map<string, typeof events>();
  for (const e of events) {
    const k = `${e.userId}|${e.workDate}`;
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k)!.push(e);
  }
  const out = new Map<string, DaySummary & { events: typeof events }>();
  for (const [k, evs] of grouped) out.set(k, { ...summariseDay(evs), events: evs });
  return out;
}

export async function orgCrew(orgId: string, includeInactive = false) {
  const db = await getDb();
  return db
    .select()
    .from(schema.users)
    .where(includeInactive ? eq(schema.users.orgId, orgId) : and(eq(schema.users.orgId, orgId), eq(schema.users.active, true)))
    .orderBy(asc(schema.users.name));
}

export async function orgJobs(orgId: string) {
  const db = await getDb();
  return db.select().from(schema.jobs).where(eq(schema.jobs.orgId, orgId)).orderBy(asc(schema.jobs.number));
}

export async function approvedDays(orgId: string, from: string, to: string) {
  const db = await getDb();
  return db
    .select()
    .from(schema.timesheetApprovals)
    .where(and(eq(schema.timesheetApprovals.orgId, orgId), gte(schema.timesheetApprovals.workDate, from), lte(schema.timesheetApprovals.workDate, to)));
}
