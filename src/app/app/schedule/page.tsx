import Link from "next/link";
import { and, eq, gte, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { addDays, formatDay, isIsoDate, localDate, weekStart } from "@/lib/time";
import { orgCrew, orgJobs } from "@/server/queries";
import { addBooking, deleteBooking } from "@/server/office-actions";

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { org } = await requireOffice();
  const { week } = await searchParams;
  const today = localDate(new Date(), org.timezone);
  const start = weekStart(isIsoDate(week) ? week : today);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const db = await getDb();
  const [crew, jobs, entries, leave] = await Promise.all([
    orgCrew(org.id),
    orgJobs(org.id),
    db.select().from(schema.scheduleEntries).where(and(eq(schema.scheduleEntries.orgId, org.id), gte(schema.scheduleEntries.date, start), lte(schema.scheduleEntries.date, dates[6]))),
    db.select().from(schema.leaveRequests).where(and(eq(schema.leaveRequests.orgId, org.id), eq(schema.leaveRequests.status, "approved"), lte(schema.leaveRequests.date, dates[6]))),
  ]);
  const activeJobs = jobs.filter((j) => j.status === "active" || j.status === "quote");
  const job = (id: string) => jobs.find((j) => j.id === id);
  const onLeave = (userId: string, d: string) =>
    leave.find((l) => l.userId === userId && l.type !== "early_finish" && l.type !== "late_start" && l.date <= d && (l.endDate ?? l.date) >= d);

  return (
    <>
      <div className="topbar">
        <h1>Schedule</h1>
        <div className="row">
          <Link className="btn small" href={`?week=${addDays(start, -7)}`}>← Prev</Link>
          <strong>{formatDay(start)} – {formatDay(dates[6])}</strong>
          <Link className="btn small" href={`?week=${addDays(start, 7)}`}>Next →</Link>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Crew</th>{dates.map((d) => <th key={d} style={d === today ? { color: "var(--brand)" } : undefined}>{formatDay(d)}</th>)}</tr></thead>
          <tbody>
            {crew.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.name}</strong></td>
                {dates.map((d) => {
                  const l = onLeave(c.id, d);
                  return (
                    <td key={d} className="small" style={{ minWidth: 120 }}>
                      {l && <span className="pill warn">{l.type.replace("_", " ")}</span>}
                      {entries.filter((e) => e.userId === c.id && e.date === d).map((e) => (
                        <form key={e.id} action={deleteBooking} style={{ marginBottom: 4 }}>
                          <input type="hidden" name="id" value={e.id} />
                          <span title={e.notes ?? ""}>{e.startTime} {job(e.jobId)?.number} {job(e.jobId)?.name}</span>{" "}
                          <button className="btn small" aria-label="Remove booking" style={{ padding: "0 0.35rem" }}>×</button>
                        </form>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Book crew on a job</h2>
        <form action={addBooking}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div style={{ flex: 2, minWidth: 220 }}><label htmlFor="jobId">Job</label>
              <select id="jobId" name="jobId" required>{activeJobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select>
            </div>
            <div><label htmlFor="date">From</label><input id="date" name="date" type="date" defaultValue={today < start ? start : today} required /></div>
            <div style={{ width: 90 }}><label htmlFor="days">Days</label><input id="days" name="days" type="number" min={1} max={14} defaultValue={1} /></div>
            <div><label htmlFor="startTime">Start</label><input id="startTime" name="startTime" type="time" defaultValue="06:30" /></div>
            <div style={{ flex: 2, minWidth: 200 }}><label htmlFor="notes">Notes</label><input id="notes" name="notes" placeholder="e.g. bring the long ladder" /></div>
          </div>
          <div className="row" style={{ margin: "0.75rem 0" }}>
            {crew.map((c) => (
              <label key={c.id} className="row" style={{ fontWeight: 400, gap: "0.3rem" }}><input type="checkbox" name="userId" value={c.id} /> {c.name}</label>
            ))}
          </div>
          <div className="row">
            <label className="row" style={{ fontWeight: 400, gap: "0.3rem" }}><input type="checkbox" name="weekends" /> Include weekends</label>
            <button className="btn primary">Book</button>
          </div>
        </form>
      </section>
    </>
  );
}
