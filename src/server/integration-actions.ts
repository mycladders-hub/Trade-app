"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/secret";
import { fetchOpenJobs } from "@/lib/servicem8";
import { pushTimesheets } from "@/lib/xero";
import { addDays, isIsoDate } from "@/lib/time";
import { approvedDays, daySummaries, orgCrew } from "./queries";

type Result = { error?: string; ok?: string } | undefined;

async function integration(orgId: string, provider: string) {
  const db = await getDb();
  const [row] = await db.select().from(schema.integrations).where(and(eq(schema.integrations.orgId, orgId), eq(schema.integrations.provider, provider)));
  return row;
}

// ---------- ServiceM8 ----------

export async function saveServiceM8Key(_: Result, form: FormData): Promise<Result> {
  const { org } = await requireAdmin();
  const key = String(form.get("apiKey") ?? "").trim();
  if (key.length < 10) return { error: "Paste the API key from ServiceM8 → Settings → API Keys." };
  try {
    await fetchOpenJobs(key);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const db = await getDb();
  await db
    .insert(schema.integrations)
    .values({ orgId: org.id, provider: "servicem8", secretEnc: encrypt(key) })
    .onConflictDoUpdate({ target: [schema.integrations.orgId, schema.integrations.provider], set: { secretEnc: encrypt(key), connectedAt: new Date() } });
  revalidatePath("/app/settings");
  return { ok: "Connected to ServiceM8." };
}

export async function importServiceM8Jobs(_: Result): Promise<Result> {
  const { org } = await requireAdmin();
  const row = await integration(org.id, "servicem8");
  if (!row?.secretEnc) return { error: "Connect ServiceM8 first." };
  try {
    const incoming = await fetchOpenJobs(decrypt(row.secretEnc));
    const db = await getDb();
    let added = 0;
    let updated = 0;
    for (const j of incoming) {
      const [existing] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.orgId, org.id), eq(schema.jobs.number, j.number)));
      if (existing) {
        // Keep any location the office set by hand.
        await db.update(schema.jobs).set({
          name: j.name, address: j.address, status: j.status, externalId: j.externalId, source: "servicem8",
          workType: existing.workType ?? j.workType,
          lat: existing.lat ?? j.lat, lng: existing.lng ?? j.lng,
        }).where(eq(schema.jobs.id, existing.id));
        updated++;
      } else {
        await db.insert(schema.jobs).values({ ...j, orgId: org.id, source: "servicem8" });
        added++;
      }
    }
    revalidatePath("/app/jobs");
    return { ok: `Imported from ServiceM8: ${added} new, ${updated} updated.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------- Xero ----------

export async function disconnect(form: FormData) {
  const { org } = await requireAdmin();
  const provider = String(form.get("provider"));
  const db = await getDb();
  await db.delete(schema.integrations).where(and(eq(schema.integrations.orgId, org.id), eq(schema.integrations.provider, provider)));
  revalidatePath("/app/settings");
}

export async function saveXeroMapping(_: Result, form: FormData): Promise<Result> {
  const { org } = await requireAdmin();
  const db = await getDb();
  const row = await integration(org.id, "xero");
  if (!row) return { error: "Connect Xero first." };
  const earningsRateId = String(form.get("earningsRateId") ?? "");
  await db.update(schema.integrations).set({ settings: { ...(row.settings ?? {}), earningsRateId } }).where(eq(schema.integrations.id, row.id));
  const crew = await orgCrew(org.id, true);
  for (const c of crew) {
    const v = form.get(`emp_${c.id}`);
    if (v === null) continue;
    await db.update(schema.users).set({ xeroEmployeeId: String(v) || null }).where(eq(schema.users.id, c.id));
  }
  revalidatePath("/app/settings");
  return { ok: "Saved." };
}

export async function pushToXero(_: Result, form: FormData): Promise<Result> {
  const { org } = await requireAdmin();
  const start = String(form.get("start") ?? "");
  const end = String(form.get("end") ?? "");
  if (!isIsoDate(start) || !isIsoDate(end) || end < start) return { error: "Pick the pay period start and end." };
  const row = await integration(org.id, "xero");
  const rateId = row?.settings?.earningsRateId;
  if (!row || !rateId) return { error: "Connect Xero and choose the earnings rate first." };

  const dates: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  if (dates.length > 31) return { error: "Pay period is longer than a month." };

  const [crew, days, approvals] = await Promise.all([orgCrew(org.id, true), daySummaries(org.id, start, end), approvedDays(org.id, start, end)]);
  const approved = new Set(approvals.map((a) => `${a.userId}|${a.workDate}`));

  const unapproved = [...days.keys()].filter((k) => !approved.has(k));
  if (unapproved.length) return { error: `${unapproved.length} day(s) in this period aren't approved yet. Approve them on the Timesheets page first.` };

  const sheets = [];
  const missing: string[] = [];
  for (const c of crew) {
    const hoursByDay = dates.map((d) => (days.get(`${c.id}|${d}`)?.workedMinutes ?? 0) / 60);
    if (hoursByDay.every((h) => h === 0)) continue;
    if (!c.xeroEmployeeId) { missing.push(c.name); continue; }
    sheets.push({ employeeId: c.xeroEmployeeId, earningsRateId: rateId, hoursByDay });
  }
  if (missing.length) return { error: `Match these people to Xero employees first: ${missing.join(", ")}` };
  if (!sheets.length) return { error: "No hours in that period." };

  try {
    await pushTimesheets(org.id, start, end, sheets);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const db = await getDb();
  for (const a of approvals) {
    await db.update(schema.timesheetApprovals).set({ exportedAt: new Date() }).where(eq(schema.timesheetApprovals.id, a.id));
  }
  return { ok: `Sent ${sheets.length} draft timesheet(s) to Xero Payroll. Review and approve them in Xero.` };
}
