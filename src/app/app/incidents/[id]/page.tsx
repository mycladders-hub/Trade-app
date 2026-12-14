import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { INCIDENT_TYPES, TREATMENTS } from "@/lib/safety";
import { formatDay, localDate, localTime } from "@/lib/time";
import { orgCrew, orgJobs } from "@/server/queries";
import { updateIncident } from "@/server/safety-actions";
import ActionForm from "@/components/action-form";

export default async function IncidentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { org } = await requireOffice();
  const { id } = await params;
  const db = await getDb();
  const [i] = await db.select().from(schema.incidents).where(and(eq(schema.incidents.id, id), eq(schema.incidents.orgId, org.id)));
  if (!i) notFound();
  const [crew, jobs] = await Promise.all([orgCrew(org.id, true), orgJobs(org.id)]);
  const person = (pid: string | null) => crew.find((c) => c.id === pid)?.name ?? "—";
  const job = jobs.find((j) => j.id === i.jobId);
  const stamp = (d: Date | null) => (d ? `${formatDay(localDate(d, org.timezone))} ${localTime(d, org.timezone)}` : "");

  const Item = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div style={{ marginBottom: "0.75rem" }}>
      <div className="small muted">{label}</div>
      <div style={{ whiteSpace: "pre-wrap" }}>{children || "—"}</div>
    </div>
  );

  return (
    <>
      <div className="topbar">
        <div>
          <Link href="/app/incidents" className="small">← Incidents</Link>
          <h1>{INCIDENT_TYPES[i.type] ?? i.type} · {formatDay(i.workDate)} {localTime(i.occurredAt, org.timezone)}</h1>
        </div>
      </div>
      <div className="grid grid-2">
        <section className="card">
          <h2>Report</h2>
          <Item label="Reported by">{person(i.reportedById)} · {stamp(i.createdAt)}</Item>
          <Item label="Job">{job ? `${job.number} · ${job.name}${job.address ? `, ${job.address}` : ""}` : null}</Item>
          {i.type === "injury" && <Item label="Treatment">{i.treatment ? TREATMENTS[i.treatment] : null}</Item>}
          <Item label="People involved">{i.peopleInvolved}</Item>
          <Item label="What happened">{i.description}</Item>
          <Item label="What was done about it">{i.actionTaken}</Item>
          <Item label="Witnesses">{i.witnesses}</Item>
          <Item label="Location">
            {i.lat != null ? <a href={`https://maps.google.com/?q=${i.lat},${i.lng}`} target="_blank" rel="noreferrer">map</a> : null}
          </Item>
          {i.photo && (
            <a href={`/api/files/${i.photo}`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/files/${i.photo}`} alt="Incident photo" style={{ maxWidth: "100%", borderRadius: 8 }} />
            </a>
          )}
        </section>

        <section className="card">
          <h2>Follow-up</h2>
          <p className="notice warn small">
            Deaths, serious injuries or illnesses, and dangerous incidents are notifiable to Workplace Health and
            Safety Queensland immediately, and the site must be left undisturbed. Check WHSQ&apos;s notifiable
            incident guidance if unsure.
          </p>
          <ActionForm action={updateIncident}>
            <input type="hidden" name="id" value={i.id} />
            <div className="field">
              <label htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue={i.status}>
                <option value="open">Open</option>
                <option value="investigating">Investigating</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="officeNotes">Investigation, corrective actions, who was told</label>
              <textarea id="officeNotes" name="officeNotes" defaultValue={i.officeNotes ?? ""} style={{ minHeight: 200 }} />
            </div>
            <div className="field">
              <label className="row" style={{ fontWeight: 400 }}>
                <input type="checkbox" name="regulatorNotified" defaultChecked={!!i.regulatorNotifiedAt} /> Notified to WHSQ
                {i.regulatorNotifiedAt && <span className="small muted">({stamp(i.regulatorNotifiedAt)})</span>}
              </label>
            </div>
          </ActionForm>
          {i.closedAt && <p className="small muted" style={{ marginTop: "0.5rem" }}>Closed by {person(i.closedById)} · {stamp(i.closedAt)}</p>}
        </section>
      </div>
    </>
  );
}
