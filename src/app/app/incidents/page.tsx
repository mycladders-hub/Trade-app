import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { INCIDENT_TYPES, TREATMENTS } from "@/lib/safety";
import { localTime } from "@/lib/time";
import { orgCrew, orgJobs } from "@/server/queries";

const STATUS: Record<string, string> = { open: "bad", investigating: "warn", closed: "good" };

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { org } = await requireOffice();
  const { show } = await searchParams;
  const db = await getDb();
  const [all, crew, jobs] = await Promise.all([
    db.select().from(schema.incidents).where(eq(schema.incidents.orgId, org.id)).orderBy(desc(schema.incidents.occurredAt)).limit(500),
    orgCrew(org.id, true),
    orgJobs(org.id),
  ]);
  const tab = show === "all" || show === "closed" ? show : "open";
  // "Open" includes ones being investigated.
  const list = tab === "all" ? all : all.filter((i) => (tab === "closed" ? i.status === "closed" : i.status !== "closed"));
  const person = (id: string | null) => crew.find((c) => c.id === id)?.name ?? "";
  const job = (id: string | null) => jobs.find((j) => j.id === id);

  return (
    <>
      <div className="topbar">
        <h1>Incidents</h1>
        <div className="row">
          {(["open", "closed", "all"] as const).map((t) => (
            <Link key={t} className={`btn small ${tab === t ? "primary" : ""}`} href={t === "open" ? "?" : `?show=${t}`}>
              {t === "open" ? "Open" : t === "closed" ? "Closed" : "All"}
            </Link>
          ))}
        </div>
      </div>
      <p className="muted small">Crew report these from the crew app. Each one also shows as an alert on Today.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Job</th><th>Reported by</th><th>What happened</th><th>Status</th></tr></thead>
          <tbody>
            {list.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/app/incidents/${i.id}`}>{i.workDate}</Link><div className="small muted">{localTime(i.occurredAt, org.timezone)}</div></td>
                <td>
                  {INCIDENT_TYPES[i.type] ?? i.type}
                  {i.treatment && i.treatment !== "none" && <div className="small muted">{TREATMENTS[i.treatment]}</div>}
                </td>
                <td className="small">{job(i.jobId) ? `${job(i.jobId)!.number} · ${job(i.jobId)!.name}` : "—"}</td>
                <td className="small">{person(i.reportedById)}</td>
                <td className="small"><Link href={`/app/incidents/${i.id}`} style={{ color: "inherit" }}>{i.description.slice(0, 120)}{i.description.length > 120 ? "…" : ""}</Link></td>
                <td><span className={`pill ${STATUS[i.status] ?? ""}`}>{i.status}</span></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={6} className="muted">{tab === "open" ? "No open incidents." : "None yet."}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
