import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { formatDay, formatHours, isIsoDate, localTime, weekStart } from "@/lib/time";
import { approvedDays, daySummaries, orgJobs } from "@/server/queries";
import { addManualTap, approveDays, deleteTap, unapproveDay } from "@/server/office-actions";

const FLAG: Record<string, [string, string]> = {
  on_site: ["on site", "good"],
  off_site: ["off site", "warn"],
  no_gps: ["no GPS", "bad"],
  no_job_location: ["job has no location", ""],
};

export default async function DayDetail({ params }: { params: Promise<{ userId: string; date: string }> }) {
  const { org } = await requireOffice();
  const { userId, date } = await params;
  if (!isIsoDate(date)) notFound();
  const db = await getDb();
  const [person] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.orgId, org.id)));
  if (!person) notFound();

  const [days, jobs, approvals] = await Promise.all([daySummaries(org.id, date, date), orgJobs(org.id), approvedDays(org.id, date, date)]);
  const s = days.get(`${userId}|${date}`);
  const approval = approvals.find((a) => a.userId === userId);
  const jobName = (id: string | null) => (id ? jobs.find((j) => j.id === id)?.name ?? "" : "");

  return (
    <>
      <div className="topbar">
        <div>
          <Link href={`/app/timesheets?week=${weekStart(date)}`} className="small">← Week</Link>
          <h1>{person.name} · {formatDay(date)}</h1>
        </div>
        {s && !s.open && (approval ? (
          <form action={unapproveDay}>
            <input type="hidden" name="userId" value={userId} /><input type="hidden" name="date" value={date} />
            <span className="pill good">Approved</span> <button className="btn small">Undo</button>
          </form>
        ) : (
          <form action={approveDays}>
            <input type="hidden" name="day" value={`${userId}|${date}`} />
            <button className="btn primary">Approve day</button>
          </form>
        ))}
      </div>

      {s ? (
        <div className="grid grid-4" style={{ marginBottom: "1rem" }}>
          <div className="card stat"><div className="num">{formatHours(s.workedMinutes)}</div><div className="label">Worked</div></div>
          <div className="card stat"><div className="num">{s.breakMinutes}m</div><div className="label">Breaks</div></div>
          {[...s.byJob].map(([jid, mins]) => (
            <div key={jid} className="card stat"><div className="num">{formatHours(mins)}</div><div className="label">{jobName(jid) || "No job"}</div></div>
          ))}
        </div>
      ) : <p className="muted">No taps this day.</p>}
      {s?.open && <p className="notice bad">This day has no clock-off. Add it below before approving.</p>}

      {s && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Tap</th><th>Job</th><th>Location</th><th>Notes</th><th></th></tr></thead>
            <tbody>
              {s.events.map((e) => (
                <tr key={e.id}>
                  <td>{localTime(e.at, org.timezone)}</td>
                  <td>{e.type.replace("_", " ")}{e.enteredLater && <span className="pill"> entered by office</span>}</td>
                  <td>{jobName(e.jobId)}</td>
                  <td>
                    {e.locationFlag && <span className={`pill ${FLAG[e.locationFlag]?.[1] ?? ""}`}>{FLAG[e.locationFlag]?.[0] ?? e.locationFlag}</span>}
                    {e.distanceM != null && <div className="small muted">{e.distanceM} m away{e.accuracyM ? ` (±${e.accuracyM} m)` : ""}</div>}
                    {e.lat != null && <a className="small" href={`https://maps.google.com/?q=${e.lat},${e.lng}`} target="_blank" rel="noreferrer">map</a>}
                  </td>
                  <td className="small">
                    {e.lateMinutes ? <div><span className="pill warn">{e.lateMinutes} min late</span></div> : null}
                    {e.reason && <div>Reason: {e.reason}</div>}
                    {e.comment && <div>{e.comment}</div>}
                    {e.blowOff != null && <div>Blow-off: {e.blowOff ? "yes" : "no"} · Clean-up: {e.cleanUp ? "yes" : "no"}</div>}
                    {e.photo && <a href={`/api/files/${e.photo}`} target="_blank" rel="noreferrer">photo</a>}{" "}
                    {e.cleanUpPhoto && <a href={`/api/files/${e.cleanUpPhoto}`} target="_blank" rel="noreferrer">clean-up photo</a>}
                  </td>
                  <td>
                    <form action={deleteTap}><input type="hidden" name="id" value={e.id} /><button className="btn small">Delete</button></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="card" style={{ marginTop: "1rem", maxWidth: 640 }}>
        <h2>Add a missed tap</h2>
        <form action={addManualTap} className="row" style={{ alignItems: "flex-end" }}>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="date" value={date} />
          <div><label htmlFor="type">Tap</label>
            <select id="type" name="type" defaultValue={s?.open ? "clock_off" : "clock_on"}>
              <option value="clock_on">Clock on</option><option value="smoko_start">Smoko start</option>
              <option value="smoko_end">Smoko end</option><option value="switch">Switch job</option><option value="clock_off">Clock off</option>
            </select>
          </div>
          <div><label htmlFor="time">Time</label><input id="time" name="time" type="time" required /></div>
          <div style={{ flex: 1, minWidth: 180 }}><label htmlFor="jobId">Job</label>
            <select id="jobId" name="jobId" defaultValue={s?.currentJobId ?? ""}>
              <option value="">—</option>
              {jobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 180 }}><label htmlFor="comment">Note</label><input id="comment" name="comment" placeholder="e.g. forgot to clock off, confirmed by phone" /></div>
          <button className="btn primary">Add</button>
        </form>
      </section>
    </>
  );
}
