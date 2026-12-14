"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireAdmin, requireOffice } from "@/lib/auth";
import { encrypt } from "@/lib/secret";
import { addDays, isIsoDate, zonedToUtc } from "@/lib/time";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---------- Alerts ----------

export async function resolveAlert(form: FormData) {
  const { user, org } = await requireOffice();
  const db = await getDb();
  await db
    .update(schema.alerts)
    .set({ resolvedAt: new Date(), resolvedById: user.id })
    .where(and(eq(schema.alerts.id, String(form.get("id"))), eq(schema.alerts.orgId, org.id)));
  revalidatePath("/app");
}

// ---------- Crew ----------

const CrewSchema = z.object({
  name: z.string().trim().min(2),
  role: z.enum(["owner", "admin", "supervisor", "crew"]),
  email: z.string().trim().toLowerCase().email().nullable(),
  phone: z.string().trim().nullable(),
  pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4–8 digits").nullable(),
  password: z.string().min(10, "Password needs at least 10 characters").nullable(),
  payRate: z.number().nonnegative().nullable(),
  active: z.boolean(),
});

export async function saveCrew(_: unknown, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { user: me, org } = await requireOffice();
  const id = str(form, "id");
  const p = CrewSchema.safeParse({
    name: str(form, "name"),
    role: str(form, "role") ?? "crew",
    email: str(form, "email"),
    phone: str(form, "phone"),
    pin: str(form, "pin"),
    password: str(form, "password"),
    payRate: num(form, "payRate"),
    active: form.get("active") === "on",
  });
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  // Only owners/admins can hand out office roles.
  if (d.role !== "crew" && me.role !== "owner" && me.role !== "admin") return { error: "Only an admin can give office access." };
  if (d.role !== "crew" && !d.email) return { error: "Office users need an email to log in." };

  const db = await getDb();
  if (d.email) {
    const [clash] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, d.email));
    if (clash && clash.id !== id) return { error: "That email is already used by another account." };
  }
  const values = {
    name: d.name,
    role: d.role,
    email: d.email,
    phone: d.phone,
    payRateCents: d.payRate != null ? Math.round(d.payRate * 100) : null,
    active: d.active,
    ...(d.pin ? { pinHash: await bcrypt.hash(d.pin, 10) } : {}),
    ...(d.password ? { passwordHash: await bcrypt.hash(d.password, 12) } : {}),
  };
  if (id) {
    const [existing] = await db.select().from(schema.users).where(and(eq(schema.users.id, id), eq(schema.users.orgId, org.id)));
    if (!existing) return { error: "Not found." };
    if (existing.role === "owner" && d.role !== "owner") return { error: "The owner's role can't be changed here." };
    await db.update(schema.users).set(values).where(eq(schema.users.id, id));
  } else {
    if (!d.pin && !d.password) return { error: "Give them a PIN (crew app) or a password (office)." };
    await db.insert(schema.users).values({ ...values, orgId: org.id });
  }
  revalidatePath("/app/crew");
  return { ok: "Saved." };
}

// ---------- Jobs ----------

/** Accepts "-27.5, 153.0" or a Google Maps link and pulls out the coordinates. */
function parseLatLng(s: string | null): { lat: number; lng: number } | null {
  if (!s) return null;
  const m = s.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/) ?? s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export async function saveJob(_: unknown, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { org } = await requireOffice();
  const id = str(form, "id");
  const number = str(form, "number");
  const name = str(form, "name");
  if (!number || !name) return { error: "Job number and name are needed." };
  const coordsText = str(form, "coords");
  const coords = parseLatLng(coordsText);
  if (coordsText && !coords) return { error: "Couldn't read the location. Paste 'lat, lng' or a Google Maps link." };
  const values = {
    number,
    name,
    address: str(form, "address"),
    workType: str(form, "workType"),
    status: str(form, "status") ?? "active",
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
  };
  const db = await getDb();
  const [clash] = await db.select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.orgId, org.id), eq(schema.jobs.number, number)));
  if (clash && clash.id !== id) return { error: `Job ${number} already exists.` };
  if (id) {
    await db.update(schema.jobs).set(values).where(and(eq(schema.jobs.id, id), eq(schema.jobs.orgId, org.id)));
  } else {
    await db.insert(schema.jobs).values({ ...values, orgId: org.id, source: "manual" });
  }
  revalidatePath("/app/jobs");
  return { ok: "Saved." };
}

// ---------- Schedule ----------

export async function addBooking(form: FormData) {
  const { org } = await requireOffice();
  const date = str(form, "date");
  const userIds = form.getAll("userId").map(String).filter(Boolean);
  const jobId = str(form, "jobId");
  const days = Math.min(Math.max(num(form, "days") ?? 1, 1), 14);
  if (!isIsoDate(date) || !jobId || userIds.length === 0) return;
  const db = await getDb();
  const [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.orgId, org.id)));
  const people = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.orgId, org.id), inArray(schema.users.id, userIds)));
  if (!job || people.length === 0) return;
  const rows = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(date, i);
    const dow = new Date(d + "T00:00:00Z").getUTCDay();
    if (days > 1 && (dow === 0 || dow === 6) && form.get("weekends") !== "on") continue;
    for (const p of people) rows.push({ orgId: org.id, date: d, userId: p.id, jobId, startTime: str(form, "startTime"), notes: str(form, "notes") });
  }
  if (rows.length) await db.insert(schema.scheduleEntries).values(rows);
  revalidatePath("/app/schedule");
}

export async function deleteBooking(form: FormData) {
  const { org } = await requireOffice();
  const db = await getDb();
  await db.delete(schema.scheduleEntries).where(and(eq(schema.scheduleEntries.id, String(form.get("id"))), eq(schema.scheduleEntries.orgId, org.id)));
  revalidatePath("/app/schedule");
}

// ---------- Requests ----------

export async function decideRequest(form: FormData) {
  const { user, org } = await requireOffice();
  const status = form.get("decision") === "approved" ? "approved" : "declined";
  const db = await getDb();
  await db
    .update(schema.leaveRequests)
    .set({ status, decidedById: user.id, decidedAt: new Date() })
    .where(and(eq(schema.leaveRequests.id, String(form.get("id"))), eq(schema.leaveRequests.orgId, org.id)));
  revalidatePath("/app/requests");
}

// ---------- Timesheets ----------

export async function approveDays(form: FormData) {
  const { user, org } = await requireOffice();
  const pairs = form.getAll("day").map(String); // "userId|date"
  const db = await getDb();
  const ids = [...new Set(pairs.map((p) => p.split("|")[0]))];
  if (!ids.length) return;
  const mine = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.orgId, org.id), inArray(schema.users.id, ids)));
  const ok = new Set(mine.map((m) => m.id));
  for (const p of pairs) {
    const [userId, workDate] = p.split("|");
    if (!ok.has(userId) || !isIsoDate(workDate)) continue;
    await db
      .insert(schema.timesheetApprovals)
      .values({ orgId: org.id, userId, workDate, approvedById: user.id })
      .onConflictDoUpdate({
        target: [schema.timesheetApprovals.userId, schema.timesheetApprovals.workDate],
        set: { status: "approved", approvedById: user.id, approvedAt: new Date() },
      });
  }
  revalidatePath("/app/timesheets", "layout");
}

export async function unapproveDay(form: FormData) {
  const { org } = await requireOffice();
  const db = await getDb();
  await db
    .delete(schema.timesheetApprovals)
    .where(
      and(
        eq(schema.timesheetApprovals.orgId, org.id),
        eq(schema.timesheetApprovals.userId, String(form.get("userId"))),
        eq(schema.timesheetApprovals.workDate, String(form.get("date"))),
      ),
    );
  revalidatePath("/app/timesheets", "layout");
}

/** Office adds a tap someone forgot (marked "entered later"). */
export async function addManualTap(form: FormData) {
  const { user, org } = await requireOffice();
  const userId = String(form.get("userId"));
  const date = String(form.get("date"));
  const time = String(form.get("time"));
  const type = String(form.get("type"));
  if (!isIsoDate(date) || !/^\d{2}:\d{2}$/.test(time)) return;
  if (!["clock_on", "smoko_start", "smoko_end", "switch", "clock_off"].includes(type)) return;
  const db = await getDb();
  const [person] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.orgId, org.id)));
  if (!person) return;
  const at = zonedToUtc(date, time, org.timezone);
  await db.insert(schema.timeEvents).values({
    orgId: org.id, userId, jobId: str(form, "jobId"), type, at, workDate: date,
    comment: str(form, "comment"), loggedById: user.id, enteredLater: true, locationFlag: null,
  });
  revalidatePath(`/app/timesheets/${userId}/${date}`);
}

export async function deleteTap(form: FormData) {
  const { org } = await requireOffice();
  const db = await getDb();
  const [e] = await db.delete(schema.timeEvents)
    .where(and(eq(schema.timeEvents.id, String(form.get("id"))), eq(schema.timeEvents.orgId, org.id)))
    .returning();
  if (e) revalidatePath(`/app/timesheets/${e.userId}/${e.workDate}`);
}

// ---------- SWMS ----------

export async function saveSwms(_: unknown, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { user, org } = await requireOffice();
  const id = str(form, "id");
  const title = str(form, "title");
  if (!title) return { error: "Give it a title." };
  const scope = str(form, "scope") ?? "all"; // all | worktype | job
  const values = {
    title,
    content: str(form, "content"),
    link: str(form, "link"),
    jobId: scope === "job" ? str(form, "jobId") : null,
    workType: scope === "worktype" ? str(form, "workType") : null,
    aiDrafted: form.get("aiDrafted") === "1",
  };
  if (scope === "job" && !values.jobId) return { error: "Pick the job." };
  if (scope === "worktype" && !values.workType) return { error: "Type the work type." };
  const db = await getDb();
  if (id) {
    const [old] = await db.select().from(schema.swms).where(and(eq(schema.swms.id, id), eq(schema.swms.orgId, org.id)));
    if (!old) return { error: "Not found." };
    // A changed SWMS is a new version: everyone signs again.
    await db.update(schema.swms).set({ ...values, version: old.version + 1 }).where(eq(schema.swms.id, id));
  } else {
    await db.insert(schema.swms).values({ ...values, orgId: org.id, createdById: user.id });
  }
  revalidatePath("/app/swms");
  redirect("/app/swms");
}

export async function deleteSwms(form: FormData) {
  const { org } = await requireOffice();
  const db = await getDb();
  await db.delete(schema.swms).where(and(eq(schema.swms.id, String(form.get("id"))), eq(schema.swms.orgId, org.id)));
  revalidatePath("/app/swms");
}

// ---------- Settings ----------

export async function saveSettings(_: unknown, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { org } = await requireAdmin();
  const tz = str(form, "timezone") ?? org.timezone;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    return { error: "Unknown timezone." };
  }
  const db = await getDb();
  await db
    .update(schema.organisations)
    .set({
      name: str(form, "name") ?? org.name,
      timezone: tz,
      geofenceMetres: Math.max(50, num(form, "geofenceMetres") ?? org.geofenceMetres),
      lateGraceMinutes: Math.max(0, num(form, "lateGraceMinutes") ?? org.lateGraceMinutes),
      smokoMinutes: Math.max(0, num(form, "smokoMinutes") ?? org.smokoMinutes),
      requirePhotoOnClockOn: form.get("requirePhotoOnClockOn") === "on",
      requireSwmsSignoff: form.get("requireSwmsSignoff") === "on",
    })
    .where(eq(schema.organisations.id, org.id));
  revalidatePath("/app", "layout");
  return { ok: "Saved." };
}

export async function saveAnthropicKey(_: unknown, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { org } = await requireAdmin();
  const key = str(form, "apiKey");
  const db = await getDb();
  if (form.get("remove") === "1") {
    await db.update(schema.organisations).set({ anthropicKeyEnc: null }).where(eq(schema.organisations.id, org.id));
    revalidatePath("/app/settings");
    return { ok: "Removed." };
  }
  if (!key || !key.startsWith("sk-ant-")) return { error: "That doesn't look like an Anthropic API key (it starts with sk-ant-)." };
  await db.update(schema.organisations).set({ anthropicKeyEnc: encrypt(key) }).where(eq(schema.organisations.id, org.id));
  revalidatePath("/app/settings");
  return { ok: "Saved. AI features are on." };
}
