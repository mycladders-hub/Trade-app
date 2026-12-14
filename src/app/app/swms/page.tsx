import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { orgJobs } from "@/server/queries";
import { deleteSwms } from "@/server/office-actions";
import SwmsEditor from "./swms-editor";

export default async function SwmsPage({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string }> }) {
  const { org } = await requireOffice();
  const sp = await searchParams;
  const db = await getDb();
  const [docs, jobs, counts] = await Promise.all([
    db.select().from(schema.swms).where(eq(schema.swms.orgId, org.id)).orderBy(desc(schema.swms.createdAt)),
    orgJobs(org.id),
    db.select({ swmsId: schema.swmsSignoffs.swmsId, n: sql<number>`count(*)::int` }).from(schema.swmsSignoffs)
      .where(eq(schema.swmsSignoffs.orgId, org.id)).groupBy(schema.swmsSignoffs.swmsId),
  ]);
  const editing = sp.edit ? docs.find((d) => d.id === sp.edit) : undefined;
  const jobLabel = (id: string | null) => {
    const j = jobs.find((x) => x.id === id);
    return j ? `${j.number} · ${j.name}` : "";
  };

  if (editing || sp.new) {
    return (
      <>
        <div className="topbar"><h1>{editing ? `Edit: ${editing.title}` : "New SWMS"}</h1><Link href="/app/swms">← All SWMS</Link></div>
        {editing && <p className="notice warn small">Saving changes makes version {editing.version + 1}. Everyone signs again on their next clock-on.</p>}
        <SwmsEditor
          doc={editing ?? null}
          jobs={jobs.filter((j) => j.status !== "archived").map((j) => ({ id: j.id, label: `${j.number} · ${j.name}`, workType: j.workType }))}
          aiReady={!!org.anthropicKeyEnc}
        />
      </>
    );
  }

  return (
    <>
      <div className="topbar"><h1>SWMS</h1><Link className="btn primary" href="?new=1">+ New SWMS</Link></div>
      <p className="muted">The crew app uses a job&apos;s own SWMS first, then the one for its work type, then the business-wide one.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Title</th><th>Applies to</th><th className="num">Version</th><th className="num">Signed</th><th></th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td>{d.title}{d.aiDrafted && <span className="pill"> AI draft</span>}</td>
                <td className="small">{d.jobId ? `Job ${jobLabel(d.jobId)}` : d.workType ? `All "${d.workType}" jobs` : "All jobs (default)"}</td>
                <td className="num">v{d.version}</td>
                <td className="num">{counts.find((c) => c.swmsId === d.id)?.n ?? 0}</td>
                <td className="row">
                  <Link className="btn small" href={`?edit=${d.id}`}>Edit</Link>
                  <form action={deleteSwms}><input type="hidden" name="id" value={d.id} /><button className="btn small">Delete</button></form>
                </td>
              </tr>
            ))}
            {docs.length === 0 && <tr><td colSpan={5} className="muted">No SWMS yet. Add a business-wide one first.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
