import Link from "next/link";
import { requireOffice } from "@/lib/auth";
import { orgJobs } from "@/server/queries";
import { saveJob } from "@/server/office-actions";
import ActionForm from "@/components/action-form";
import type { Job } from "@/db/schema";

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ edit?: string; show?: string }> }) {
  const { org } = await requireOffice();
  const { edit, show } = await searchParams;
  const all = await orgJobs(org.id);
  const jobs = show === "all" ? all : all.filter((j) => j.status !== "complete" && j.status !== "archived");
  const editing = edit ? all.find((j) => j.id === edit) : undefined;

  return (
    <>
      <div className="topbar">
        <h1>Jobs</h1>
        <div className="row">
          <Link className="btn small" href={show === "all" ? "?" : "?show=all"}>{show === "all" ? "Hide finished" : "Show finished"}</Link>
          <Link className="btn small" href="/app/settings#servicem8">Import from ServiceM8</Link>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Job</th><th>Type</th><th>GPS</th><th></th></tr></thead>
            <tbody>
              {[...jobs].reverse().map((j) => (
                <tr key={j.id}>
                  <td>{j.number}</td>
                  <td>{j.name}<div className="small muted">{j.address}</div></td>
                  <td className="small">{j.workType}<div><span className="pill">{j.status}</span></div></td>
                  <td>{j.lat != null ? <span className="pill good">set</span> : <span className="pill warn">missing</span>}</td>
                  <td><Link className="btn small" href={`?edit=${j.id}`}>Edit</Link></td>
                </tr>
              ))}
              {jobs.length === 0 && <tr><td colSpan={5} className="muted">No jobs yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <section className="card">
          <h2>{editing ? `Edit job ${editing.number}` : "Add a job"}</h2>
          <JobForm key={editing?.id ?? "new"} j={editing} />
          {editing && <p style={{ marginTop: "0.5rem" }}><Link href="/app/jobs">+ Add a new job instead</Link></p>}
        </section>
      </div>
    </>
  );
}

function JobForm({ j }: { j?: Job }) {
  return (
    <ActionForm action={saveJob}>
      {j && <input type="hidden" name="id" value={j.id} />}
      <div className="row">
        <div className="field" style={{ width: 120 }}><label htmlFor="number">Job #</label><input id="number" name="number" defaultValue={j?.number} required /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="name">Name / client</label><input id="name" name="name" defaultValue={j?.name} required /></div>
      </div>
      <div className="field"><label htmlFor="address">Address</label><input id="address" name="address" defaultValue={j?.address ?? ""} /></div>
      <div className="field">
        <label htmlFor="coords">Location for GPS check</label>
        <input id="coords" name="coords" defaultValue={j?.lat != null ? `${j.lat}, ${j.lng}` : ""} placeholder="-27.4698, 153.0251  or paste a Google Maps link" />
        <p className="small muted">In Google Maps, right-click the roof and click the numbers to copy them.</p>
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="workType">Work type</label><input id="workType" name="workType" defaultValue={j?.workType ?? ""} placeholder="Re-roof, Gutters, Box gutter…" list="worktypes" /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={j?.status ?? "active"}>
            <option value="quote">Quote</option><option value="active">Active</option><option value="complete">Complete</option><option value="archived">Archived</option>
          </select>
        </div>
      </div>
      <datalist id="worktypes"><option value="Re-roof" /><option value="Gutters" /><option value="Box gutter" /><option value="Cladding" /><option value="Repairs" /></datalist>
    </ActionForm>
  );
}
