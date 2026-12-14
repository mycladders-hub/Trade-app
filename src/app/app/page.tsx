import Link from "next/link";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { formatHours, localDate, localTime } from "@/lib/time";
import { daySummaries, orgCrew, orgJobs } from "@/server/queries";
import { resolveAlert } from "@/server/office-actions";
import { EXPIRY_WARNING_DAYS, expiryState } from "@/lib/safety";

export default async function Today({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { org } = await requireOffice();
  const { welcome } = await searchParams;
  const db = await getDb();
  const today = localDate(new Date(), org.timezone);

  const [crew, jobs, days, bookings, alerts, pendingRequests, tickets] = await Promise.all([
    orgCrew(org.id),
    orgJobs(org.id),
    daySummaries(org.id, today, today),
    db.select().from(schema.scheduleEntries).where(and(eq(schema.scheduleEntries.orgId, org.id), eq(schema.scheduleEntries.date, today))),
    db.select().from(schema.alerts).where(and(eq(schema.alerts.orgId, org.id), isNull(schema.alerts.resolvedAt))).orderBy(desc(schema.alerts.createdAt)).limit(50),
    db.select({ id: schema.leaveRequests.id }).from(schema.leaveRequests).where(and(eq(schema.leaveRequests.orgId, org.id), eq(schema.leaveRequests.status, "pending"))),
    db.select({ userId: schema.tickets.userId, expiresOn: schema.tickets.expiresOn }).from(schema.tickets).where(eq(schema.tickets.orgId, org.id)),
  ]);
  const activeIds = new Set(crew.map((c) => c.id));
  const ticketsToCheck = tickets.filter((t) => activeIds.has(t.userId) && ["expired", "soon"].includes(expiryState(t.expiresOn, today))).length;
  const jobName = (id: string | null) => (id ? jobs.find((j) => j.id === id)?.name ?? "" : "");
  const person = (id: string | null) => crew.find((c) => c.id === id)?.name ?? "";

  const rows = crew.map((c) => {
    const d = days.get(`${c.id}|${today}`);
    const booked = bookings.filter((b) => b.userId === c.id);
    const state = !d ? "not_on" : d.open ? (d.onSmoko ? "smoko" : "on") : "off";
    return { c, d, booked, state };
  }).filter((r) => r.d || r.booked.length || r.c.role === "crew");

  const counts = {
    on: rows.filter((r) => r.state === "on" || r.state === "smoko").length,
    bookedNotOn: rows.filter((r) => r.state === "not_on" && r.booked.length).length,
    hours: rows.reduce((s, r) => s + (r.d?.workedMinutes ?? 0), 0),
  };

  return (
    <>
      <div className="topbar"><h1>Today</h1><span className="muted">{today}</span></div>
      {welcome && (
        <div className="notice" style={{ marginBottom: "1rem" }}>
          <strong>Welcome.</strong> Set up in this order: <Link href="/app/jobs">add jobs</Link> (with location for GPS checks),{" "}
          <Link href="/app/crew">add crew with PINs</Link>, <Link href="/app/swms">add a SWMS</Link>, then send crew to <strong>/c/{org.slug}</strong>.
        </div>
      )}
      {ticketsToCheck > 0 && (
        <p className="notice warn" style={{ marginBottom: "1rem" }}>
          {ticketsToCheck} licence{ticketsToCheck === 1 ? " or ticket has" : "s or tickets have"} expired or expire within {EXPIRY_WARNING_DAYS} days. <Link href="/app/tickets">See tickets</Link>
        </p>
      )}
      <div className="grid grid-4" style={{ marginBottom: "1rem" }}>
        <div className="card stat"><div className="num">{counts.on}</div><div className="label">On the tools now</div></div>
        <div className="card stat"><div className="num">{counts.bookedNotOn}</div><div className="label">Booked but not clocked on</div></div>
        <div className="card stat"><div className="num">{formatHours(counts.hours)}</div><div className="label">Hours so far today</div></div>
        <Link href="/app/requests" className="card stat" style={{ textDecoration: "none", color: "inherit" }}><div className="num">{pendingRequests.length}</div><div className="label">Requests waiting</div></Link>
      </div>

      <div className="grid grid-2">
        <section>
          <h2>Crew</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Status</th><th>Job</th><th className="num">Hours</th></tr></thead>
              <tbody>
                {rows.map(({ c, d, booked, state }) => (
                  <tr key={c.id}>
                    <td><Link href={`/app/timesheets/${c.id}/${today}`}>{c.name}</Link></td>
                    <td>
                      {state === "on" && <span className="pill good">on since {d?.firstOn ? localTime(d.firstOn, org.timezone) : ""}</span>}
                      {state === "smoko" && <span className="pill warn">smoko</span>}
                      {state === "off" && <span className="pill">off {d?.lastOff ? localTime(d.lastOff, org.timezone) : ""}</span>}
                      {state === "not_on" && (booked.length ? <span className="pill bad">booked {booked[0].startTime ?? ""}, not on</span> : <span className="pill">—</span>)}
                    </td>
                    <td className="small">{d?.currentJobId ? jobName(d.currentJobId) : booked.map((b) => jobName(b.jobId)).join(", ")}</td>
                    <td className="num">{d ? formatHours(d.workedMinutes) : ""}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={4} className="muted">No crew yet. <Link href="/app/crew">Add crew</Link>.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2>Alerts</h2>
          {alerts.length === 0 && <p className="muted">Nothing needs a look.</p>}
          <div className="stack">
            {alerts.map((a) => (
              <div key={a.id} className="card" style={{ padding: "0.7rem 0.9rem" }}>
                <div className="row spread">
                  <span className={`pill ${a.type === "late" || a.type === "off_site" ? "warn" : a.type === "request" ? "" : "bad"}`}>{a.type.replace(/_/g, " ")}</span>
                  <span className="muted small">{a.workDate}</span>
                </div>
                <div style={{ margin: "0.35rem 0" }}><strong>{person(a.userId)}</strong>{a.jobId ? ` · ${jobName(a.jobId)}` : ""}</div>
                <div className="small">{a.details}</div>
                <form action={resolveAlert} style={{ marginTop: "0.4rem" }}>
                  <input type="hidden" name="id" value={a.id} />
                  <button className="btn small">Mark as seen</button>
                </form>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
