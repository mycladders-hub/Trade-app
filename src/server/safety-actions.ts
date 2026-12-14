"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireCrew, requireOffice } from "@/lib/auth";
import { INCIDENT_TYPES, TICKET_KINDS, TREATMENTS } from "@/lib/safety";
import { savePhoto } from "@/lib/storage";
import { addDays, localDate, zonedToUtc } from "@/lib/time";
import type { TapResult } from "./clock-actions";

type FormState = { error?: string; ok?: string } | undefined;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string" && v.trim() !== ""));

// ---------- Incidents (crew) ----------

const IncidentSchema = z.object({
  type: z.enum(Object.keys(INCIDENT_TYPES) as [string, ...string[]]),
  date: isoDate,
  time: z.string().regex(/^\d{2}:\d{2}$/),
  jobId: z.string().optional(),
  peopleInvolved: z.string().trim().max(500).optional(),
  treatment: z.enum(Object.keys(TREATMENTS) as [string, ...string[]]).optional(),
  description: z.string().trim().min(5, "Say what happened.").max(4000),
  actionTaken: z.string().trim().max(2000).optional(),
  witnesses: z.string().trim().max(500).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

export async function reportIncident(form: FormData): Promise<TapResult> {
  const { user, org } = await requireCrew();
  const p = IncidentSchema.safeParse(fields(form));
  if (!p.success) {
    const noDescription = p.error.issues.some((i) => i.path[0] === "description");
    return { ok: false, error: noDescription ? "Say what happened." : "Fill in the type, when, and what happened." };
  }
  const d = p.data;
  const today = localDate(new Date(), org.timezone);
  if (d.date > today || d.date < addDays(today, -60)) return { ok: false, error: "Check the date." };

  const db = await getDb();
  let job: typeof schema.jobs.$inferSelect | undefined;
  if (d.jobId) {
    [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, d.jobId), eq(schema.jobs.orgId, org.id)));
    if (!job) return { ok: false, error: "That job wasn't found." };
  }
  let photo: string | null;
  try {
    photo = await savePhoto(org.id, form.get("photo") as File | null);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  const treatment = d.type === "injury" ? d.treatment ?? null : null;
  await db.transaction(async (tx) => {
    await tx.insert(schema.incidents).values({
      orgId: org.id,
      reportedById: user.id,
      jobId: job?.id ?? null,
      type: d.type,
      occurredAt: zonedToUtc(d.date, d.time, org.timezone),
      workDate: d.date,
      peopleInvolved: d.peopleInvolved ?? null,
      treatment,
      description: d.description,
      actionTaken: d.actionTaken ?? null,
      witnesses: d.witnesses ?? null,
      photo,
      lat: d.lat ?? null,
      lng: d.lng ?? null,
    });
    const what = INCIDENT_TYPES[d.type] + (treatment ? ` (${TREATMENTS[treatment].toLowerCase()})` : "");
    await tx.insert(schema.alerts).values({
      orgId: org.id, workDate: d.date, userId: user.id, jobId: job?.id ?? null, type: "incident",
      details: `${what} reported at ${d.time}: ${d.description.slice(0, 160)}${d.description.length > 160 ? "…" : ""}`,
    });
  });
  revalidatePath("/crew");
  revalidatePath("/app");
  revalidatePath("/app/incidents");
  return { ok: true, message: "Report sent to the office. Thanks for reporting it." };
}

// ---------- Incidents (office) ----------

export async function updateIncident(_: FormState, form: FormData): Promise<FormState> {
  const { user, org } = await requireOffice();
  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (!["open", "investigating", "closed"].includes(status)) return { error: "Pick a status." };
  const officeNotes = String(form.get("officeNotes") ?? "").trim().slice(0, 8000) || null;
  const notified = form.get("regulatorNotified") === "on";

  const db = await getDb();
  const [inc] = await db.select().from(schema.incidents).where(and(eq(schema.incidents.id, id), eq(schema.incidents.orgId, org.id)));
  if (!inc) return { error: "Incident not found." };
  await db
    .update(schema.incidents)
    .set({
      status,
      officeNotes,
      regulatorNotifiedAt: notified ? inc.regulatorNotifiedAt ?? new Date() : null,
      closedById: status === "closed" ? inc.closedById ?? user.id : null,
      closedAt: status === "closed" ? inc.closedAt ?? new Date() : null,
    })
    .where(and(eq(schema.incidents.id, id), eq(schema.incidents.orgId, org.id)));
  revalidatePath("/app/incidents", "layout");
  return { ok: "Saved." };
}

// ---------- Tickets ----------

const TicketSchema = z.object({
  kind: z.enum(Object.keys(TICKET_KINDS) as [string, ...string[]]),
  name: z.string().trim().max(120).optional(),
  number: z.string().trim().max(80).optional(),
  expiresOn: isoDate.optional(),
});

async function insertTicket(orgId: string, userId: string, form: FormData, verifiedById: string | null): Promise<string | null> {
  const p = TicketSchema.safeParse(fields(form));
  if (!p.success) return "Pick the ticket type and check the expiry date.";
  if (p.data.kind === "other" && !p.data.name) return "Give the ticket a name.";
  let photo: string | null;
  try {
    photo = await savePhoto(orgId, form.get("photo") as File | null);
  } catch (e) {
    return (e as Error).message;
  }
  const db = await getDb();
  await db.insert(schema.tickets).values({
    orgId, userId,
    kind: p.data.kind,
    name: p.data.kind === "other" ? p.data.name ?? null : null,
    number: p.data.number ?? null,
    expiresOn: p.data.expiresOn ?? null,
    photo,
    verifiedById,
    verifiedAt: verifiedById ? new Date() : null,
  });
  return null;
}

/** Crew add their own ticket. The office verifies it against the card. */
export async function addMyTicket(form: FormData): Promise<TapResult> {
  const { user, org } = await requireCrew();
  const err = await insertTicket(org.id, user.id, form, null);
  if (err) return { ok: false, error: err };
  revalidatePath("/crew");
  revalidatePath("/app/tickets");
  return { ok: true, message: "Ticket added. The office will check it." };
}

/** Crew can remove their own ticket until the office has verified it. */
export async function deleteMyTicket(form: FormData) {
  const { user, org } = await requireCrew();
  const db = await getDb();
  await db
    .delete(schema.tickets)
    .where(and(
      eq(schema.tickets.id, String(form.get("id") ?? "")),
      eq(schema.tickets.orgId, org.id),
      eq(schema.tickets.userId, user.id),
      isNull(schema.tickets.verifiedAt),
    ));
  revalidatePath("/crew");
  revalidatePath("/app/tickets");
}

/** Office adds a ticket for someone. Counts as verified. */
export async function saveTicket(_: FormState, form: FormData): Promise<FormState> {
  const { user, org } = await requireOffice();
  const userId = String(form.get("userId") ?? "");
  const db = await getDb();
  const [person] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.orgId, org.id)));
  if (!person) return { error: "Pick a person." };
  const err = await insertTicket(org.id, person.id, form, user.id);
  if (err) return { error: err };
  revalidatePath("/app/tickets");
  revalidatePath("/app");
  return { ok: "Ticket added." };
}

export async function verifyTicket(form: FormData) {
  const { user, org } = await requireOffice();
  const db = await getDb();
  await db
    .update(schema.tickets)
    .set({ verifiedById: user.id, verifiedAt: new Date() })
    .where(and(eq(schema.tickets.id, String(form.get("id") ?? "")), eq(schema.tickets.orgId, org.id)));
  revalidatePath("/app/tickets");
}

export async function deleteTicket(form: FormData) {
  const { org } = await requireOffice();
  const db = await getDb();
  await db.delete(schema.tickets).where(and(eq(schema.tickets.id, String(form.get("id") ?? "")), eq(schema.tickets.orgId, org.id)));
  revalidatePath("/app/tickets");
  revalidatePath("/app");
}
