import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireCrew, OFFICE_ROLES, type Role } from "@/lib/auth";
import { summariseDay } from "@/lib/hours";
import { formatHours, localDate, localTime } from "@/lib/time";
import { logout } from "@/server/auth-actions";
import { swmsForJob } from "@/server/swms";
import ClockPanel from "./clock-panel";
import RequestForm from "./request-form";
import IncidentForm from "./incident-form";
import TicketsCard from "./tickets-card";
import { expiryState, ticketLabel } from "@/lib/safety";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function CrewHome() {
  const { user, org } = await requireCrew();
  const db = await getDb();
  const today = localDate(new Date(), org.timezone);

  const [events, bookings, jobs, myRequests, signoffs, myTickets] = await Promise.all([
    db.select().from(schema.timeEvents)
      .where(and(eq(schema.timeEvents.userId, user.id), eq(schema.timeEvents.workDate, today)))
      .orderBy(asc(schema.timeEvents.at)),
    db.select({ entry: schema.scheduleEntries, job: schema.jobs }).from(schema.scheduleEntries)
      .innerJoin(schema.jobs, eq(schema.scheduleEntries.jobId, schema.jobs.id))
      .where(and(eq(schema.scheduleEntries.userId, user.id), eq(schema.scheduleEntries.date, today)))
      .orderBy(asc(schema.scheduleEntries.startTime)),
    db.select().from(schema.jobs)
      .where(and(eq(schema.jobs.orgId, org.id), inArray(schema.jobs.status, ["active", "quote"])))
      .orderBy(desc(schema.jobs.number)),
    db.select().from(schema.leaveRequests)
      .where(eq(schema.leaveRequests.userId, user.id))
      .orderBy(desc(schema.leaveRequests.createdAt)).limit(5),
    db.select().from(schema.swmsSignoffs).where(eq(schema.swmsSignoffs.userId, user.id)),
    db.select().from(schema.tickets).where(and(eq(schema.tickets.userId, user.id), eq(schema.tickets.orgId, org.id)))
      .orderBy(asc(schema.tickets.kind)),
  ]);

  const day = summariseDay(events);
  const state = !day.open ? "off" : day.onSmoko ? "smoko" : "on";
  const jobName = (id: string | null) => jobs.find((j) => j.id === id)?.name ?? bookings.find((b) => b.job.id === id)?.job.name ?? "";

  // Jobs the person might pick, booked ones first, each with its SWMS state.
  const bookedIds = new Set(bookings.map((b) => b.job.id));
  const ordered = [...bookings.map((b) => b.job), ...jobs.filter((j) => !bookedIds.has(j.id))];
  const jobOptions = await Promise.all(
    ordered.map(async (j) => {
      const s = org.requireSwmsSignoff ? await swmsForJob(org.id, j.id) : null;
      const signed = !s || signoffs.some((x) => x.swmsId === s.id && x.swmsVersion === s.version && x.jobId === j.id);
      return {
        id: j.id,
        label: `${j.number} · ${j.name}`,
        lat: j.lat,
        lng: j.lng,
        booked: bookedIds.has(j.id),
        swms: s && !signed ? { id: s.id, title: s.title, content: s.content, link: s.link } : null,
      };
    }),
  );

  return (
    <main className="phone">
      <header>
        <div>
          <strong>{user.name}</strong>
          <div className="muted small">{org.name}</div>
        </div>
        <div className="row">
          {OFFICE_ROLES.includes(user.role as Role) && <Link className="btn small" href="/app">Office</Link>}
          <form action={logout}><button className="btn small">Log out</button></form>
        </div>
      </header>

      <div className={`status-banner ${state}`}>
        <div className="small">{new Date().toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: org.timezone })}</div>
        <div className="big">
          {state === "off" ? (events.length ? "Clocked off" : "Not clocked on") : state === "smoko" ? "On smoko" : "Working"}
        </div>
        {state !== "off" && <div>{jobName(day.currentJobId)}</div>}
        <div className="small">Today: {formatHours(day.workedMinutes)} worked{day.breakMinutes ? ` · ${day.breakMinutes} min break` : ""}</div>
      </div>

      <ClockPanel
        state={state}
        jobs={jobOptions}
        defaultJobId={day.currentJobId ?? bookings[0]?.job.id ?? ""}
        geofence={org.geofenceMetres}
        requirePhoto={org.requirePhotoOnClockOn}
      />

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Today&apos;s bookings</h2>
        {bookings.length === 0 && <p className="muted">Nothing booked. Pick your job when you clock on.</p>}
        {bookings.map((b) => (
          <div key={b.entry.id} className="row spread" style={{ padding: "0.35rem 0" }}>
            <div>
              <strong>{b.job.number} · {b.job.name}</strong>
              <div className="muted small">{b.job.address}</div>
              {b.entry.notes && <div className="small">{b.entry.notes}</div>}
            </div>
            <span className="pill">{b.entry.startTime ?? "—"}</span>
          </div>
        ))}
      </section>

      {events.length > 0 && (
        <section className="card" style={{ marginTop: "1rem" }}>
          <h2>Today&apos;s taps</h2>
          {events.map((e) => (
            <div key={e.id} className="row spread small" style={{ padding: "0.2rem 0" }}>
              <span>{localTime(e.at, org.timezone)} · {e.type.replace("_", " ")} {e.jobId ? `· ${jobName(e.jobId)}` : ""}</span>
              {e.locationFlag === "off_site" && <span className="pill warn">off site</span>}
            </div>
          ))}
        </section>
      )}

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Incident, near miss or hazard</h2>
        <IncidentForm
          today={today}
          now={localTime(new Date(), org.timezone)}
          jobs={ordered.map((j) => ({ id: j.id, label: `${j.number} · ${j.name}` }))}
          defaultJobId={day.currentJobId ?? bookings[0]?.job.id ?? ""}
        />
      </section>

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Sick, leave or early finish</h2>
        <RequestForm today={today} />
        {myRequests.length > 0 && (
          <div style={{ marginTop: "0.75rem" }}>
            {myRequests.map((r) => (
              <div key={r.id} className="row spread small" style={{ padding: "0.2rem 0" }}>
                <span>{r.type.replace("_", " ")} · {r.date}{r.endDate ? ` → ${r.endDate}` : ""}</span>
                <span className={`pill ${r.status === "approved" ? "good" : r.status === "declined" ? "bad" : ""}`}>{r.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>My tickets</h2>
        <TicketsCard
          rows={myTickets.map((t) => ({
            id: t.id,
            label: ticketLabel(t),
            number: t.number,
            expiresOn: t.expiresOn,
            state: expiryState(t.expiresOn, today),
            verified: !!t.verifiedAt,
          }))}
        />
      </section>
    </main>
  );
}
