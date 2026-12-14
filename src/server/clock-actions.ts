"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireCrew } from "@/lib/auth";
import { locationCheck } from "@/lib/geo";
import { summariseDay } from "@/lib/hours";
import { localDate, localTime, minutesOfDay } from "@/lib/time";
import { savePhoto } from "@/lib/storage";
import { swmsForJob, unsignedSwms } from "./swms";

export type TapResult =
  | { ok: true; message: string }
  | { ok: false; error: string; needReason?: boolean; needSwms?: { id: string; title: string } };

const TapSchema = z.object({
  type: z.enum(["clock_on", "smoko_start", "smoko_end", "switch", "clock_off"]),
  jobId: z.string().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  accuracy: z.coerce.number().optional(),
  reason: z.string().trim().max(500).optional(),
  comment: z.string().trim().max(1000).optional(),
  blowOff: z.enum(["yes", "no"]).optional(),
  cleanUp: z.enum(["yes", "no"]).optional(),
});

const ALLOWED_FROM: Record<string, Array<"off" | "on" | "smoko">> = {
  clock_on: ["off"],
  smoko_start: ["on"],
  smoko_end: ["smoko"],
  switch: ["on"],
  clock_off: ["on", "smoko"],
};

export async function recordTap(form: FormData): Promise<TapResult> {
  const { user, org } = await requireCrew();
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string" && v !== ""));
  const parsed = TapSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Something was missing. Try again." };
  const t = parsed.data;

  const db = await getDb();
  const now = new Date();
  const workDate = localDate(now, org.timezone);

  const todays = await db
    .select()
    .from(schema.timeEvents)
    .where(and(eq(schema.timeEvents.userId, user.id), eq(schema.timeEvents.workDate, workDate)))
    .orderBy(asc(schema.timeEvents.at));
  const day = summariseDay(todays);
  const state = !day.open ? "off" : day.onSmoko ? "smoko" : "on";
  if (!ALLOWED_FROM[t.type].includes(state)) {
    return { ok: false, error: "That doesn't match where you're at. Refresh and try again." };
  }

  // Which job this tap is for.
  const needsJob = t.type === "clock_on" || t.type === "switch";
  const jobId = needsJob ? t.jobId : day.currentJobId ?? undefined;
  if (needsJob && !jobId) return { ok: false, error: "Pick a job first." };
  const job = jobId
    ? (await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.orgId, org.id))))[0]
    : undefined;
  if (needsJob && !job) return { ok: false, error: "That job wasn't found." };

  // SWMS must be signed before starting on a job.
  if (needsJob && org.requireSwmsSignoff && job) {
    const s = await unsignedSwms(org.id, user.id, job.id);
    if (s) return { ok: false, error: "Sign the SWMS for this job first.", needSwms: { id: s.id, title: s.title } };
  }

  // Location check.
  const loc = locationCheck({ lat: t.lat, lng: t.lng, accuracyM: t.accuracy }, job ?? null, org.geofenceMetres);
  const offSiteTap = (t.type === "clock_on" || t.type === "switch" || t.type === "clock_off") && loc.flag === "off_site";
  if (offSiteTap && !t.reason) {
    return {
      ok: false,
      needReason: true,
      error: `You're about ${formatDistance(loc.distanceM)} from ${job?.name ?? "the job"}. Say why.`,
    };
  }

  // Late check on the first clock-on against the schedule.
  let lateMinutes: number | null = null;
  if (t.type === "clock_on" && !day.firstOn && job) {
    const [booking] = await db
      .select()
      .from(schema.scheduleEntries)
      .where(
        and(
          eq(schema.scheduleEntries.userId, user.id),
          eq(schema.scheduleEntries.date, workDate),
          eq(schema.scheduleEntries.jobId, job.id),
        ),
      );
    if (booking?.startTime) {
      const diff = minutesOfDay(localTime(now, org.timezone)) - minutesOfDay(booking.startTime);
      if (diff > org.lateGraceMinutes) lateMinutes = diff;
    }
  }

  let photo: string | null = null;
  let cleanUpPhoto: string | null = null;
  try {
    photo = await savePhoto(org.id, form.get("photo") as File | null);
    cleanUpPhoto = await savePhoto(org.id, form.get("cleanUpPhoto") as File | null);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (t.type === "clock_on" && org.requirePhotoOnClockOn && !photo) {
    return { ok: false, error: "Take a site photo to clock on." };
  }

  await db.transaction(async (tx) => {
    await tx.insert(schema.timeEvents).values({
      orgId: org.id,
      userId: user.id,
      jobId: job?.id ?? null,
      type: t.type,
      at: now,
      workDate,
      lat: t.lat ?? null,
      lng: t.lng ?? null,
      accuracyM: t.accuracy != null ? Math.round(t.accuracy) : null,
      distanceM: loc.distanceM,
      locationFlag: loc.flag,
      reason: t.reason ?? null,
      comment: t.comment ?? null,
      lateMinutes,
      photo,
      blowOff: t.blowOff ? t.blowOff === "yes" : null,
      cleanUp: t.cleanUp ? t.cleanUp === "yes" : null,
      cleanUpPhoto,
      loggedById: user.id,
    });

    const alerts: (typeof schema.alerts.$inferInsert)[] = [];
    if (offSiteTap) {
      alerts.push({
        orgId: org.id, workDate, userId: user.id, jobId: job?.id, type: "off_site",
        details: `${label(t.type)} ${formatDistance(loc.distanceM)} from site. Reason: ${t.reason}`,
      });
    }
    if (lateMinutes) {
      alerts.push({
        orgId: org.id, workDate, userId: user.id, jobId: job?.id, type: "late",
        details: `Clocked on ${lateMinutes} min after the booked start.`,
      });
    }
    if (loc.flag === "no_gps" && t.type === "clock_on") {
      alerts.push({ orgId: org.id, workDate, userId: user.id, jobId: job?.id, type: "no_gps", details: "Clocked on without GPS." });
    }
    if (t.type === "clock_off" && (t.blowOff === "no" || t.cleanUp === "no")) {
      alerts.push({
        orgId: org.id, workDate, userId: user.id, jobId: job?.id, type: "site_left_unclean",
        details: [t.blowOff === "no" && "No blow-off", t.cleanUp === "no" && "No clean-up"].filter(Boolean).join(", ") + (t.comment ? `. ${t.comment}` : ""),
      });
    }
    if (alerts.length) await tx.insert(schema.alerts).values(alerts);
  });

  revalidatePath("/crew");
  revalidatePath("/app");
  return { ok: true, message: `${label(t.type)} at ${localTime(now, org.timezone)}${job ? ` · ${job.name}` : ""}` };
}

export async function signSwms(form: FormData): Promise<TapResult> {
  const { user, org } = await requireCrew();
  const jobId = String(form.get("jobId") ?? "");
  const signedAs = String(form.get("signedAs") ?? "").trim();
  if (!signedAs) return { ok: false, error: "Type your name to sign." };
  const s = await swmsForJob(org.id, jobId);
  if (!s) return { ok: false, error: "No SWMS for that job." };
  const db = await getDb();
  await db.insert(schema.swmsSignoffs).values({
    orgId: org.id, swmsId: s.id, swmsVersion: s.version, userId: user.id, jobId, signedAs,
  });
  revalidatePath("/crew");
  return { ok: true, message: `Signed ${s.title}` };
}

const RequestSchema = z.object({
  type: z.enum(["sick", "annual_leave", "early_finish", "late_start", "other"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().max(10).optional(),
  reason: z.string().trim().max(1000).optional(),
});

export async function submitRequest(form: FormData): Promise<TapResult> {
  const { user, org } = await requireCrew();
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => v !== ""));
  const p = RequestSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "Pick a type and a date." };
  const db = await getDb();
  await db.insert(schema.leaveRequests).values({ orgId: org.id, userId: user.id, ...p.data });
  await db.insert(schema.alerts).values({
    orgId: org.id, workDate: p.data.date, userId: user.id, type: "request",
    details: `New ${p.data.type.replace("_", " ")} request for ${p.data.date}.`,
  });
  revalidatePath("/crew");
  revalidatePath("/app/requests");
  return { ok: true, message: "Request sent to the office." };
}

function label(type: string) {
  return (
    { clock_on: "Clocked on", smoko_start: "Smoko started", smoko_end: "Back from smoko", switch: "Switched job", clock_off: "Clocked off" } as Record<string, string>
  )[type] ?? type;
}

function formatDistance(m: number | null) {
  if (m == null) return "an unknown distance";
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
}
