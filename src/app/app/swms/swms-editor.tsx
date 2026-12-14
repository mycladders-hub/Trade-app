"use client";

import { useActionState, useState, useTransition } from "react";
import { saveSwms } from "@/server/office-actions";
import { draftSwms } from "@/server/ai-actions";

type Doc = { id: string; title: string; content: string | null; link: string | null; jobId: string | null; workType: string | null; aiDrafted: boolean };

export default function SwmsEditor({ doc, jobs, aiReady }: { doc: Doc | null; jobs: { id: string; label: string; workType: string | null }[]; aiReady: boolean }) {
  const [state, save, saving] = useActionState(saveSwms, undefined);
  const [scope, setScope] = useState(doc?.jobId ? "job" : doc?.workType ? "worktype" : "all");
  const [jobId, setJobId] = useState(doc?.jobId ?? "");
  const [workType, setWorkType] = useState(doc?.workType ?? "");
  const [content, setContent] = useState(doc?.content ?? "");
  const [notes, setNotes] = useState("");
  const [aiDrafted, setAiDrafted] = useState(doc?.aiDrafted ?? false);
  const [aiError, setAiError] = useState("");
  const [drafting, startDraft] = useTransition();

  function draft() {
    setAiError("");
    startDraft(async () => {
      const r = await draftSwms({ jobId: scope === "job" ? jobId : undefined, workType: scope === "worktype" ? workType : jobs.find((j) => j.id === jobId)?.workType ?? undefined, notes });
      if (r.error) setAiError(r.error);
      if (r.text) {
        setContent(r.text);
        setAiDrafted(true);
      }
    });
  }

  return (
    <div className="grid grid-2">
      <form action={save} className="card">
        {doc && <input type="hidden" name="id" value={doc.id} />}
        <input type="hidden" name="aiDrafted" value={aiDrafted ? "1" : "0"} />
        <div className="field"><label htmlFor="title">Title</label><input id="title" name="title" defaultValue={doc?.title} required placeholder="SWMS – Re-roof (generic)" /></div>
        <div className="field">
          <label htmlFor="scope">Applies to</label>
          <select id="scope" name="scope" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All jobs (business default)</option>
            <option value="worktype">All jobs of a work type</option>
            <option value="job">One job</option>
          </select>
        </div>
        {scope === "worktype" && <div className="field"><label htmlFor="workType">Work type</label><input id="workType" name="workType" value={workType} onChange={(e) => setWorkType(e.target.value)} placeholder="Re-roof" /></div>}
        {scope === "job" && (
          <div className="field"><label htmlFor="jobId">Job</label>
            <select id="jobId" name="jobId" value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">Pick a job</option>
              {jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
            </select>
          </div>
        )}
        <div className="field"><label htmlFor="link">Link to the document (optional)</label><input id="link" name="link" type="url" defaultValue={doc?.link ?? ""} placeholder="Google Doc or PDF link" /></div>
        <div className="field">
          <label htmlFor="content">SWMS text (shown to crew before they sign)</label>
          <textarea id="content" name="content" value={content} onChange={(e) => setContent(e.target.value)} style={{ minHeight: 420, fontFamily: "ui-monospace, monospace", fontSize: 13 }} />
        </div>
        {aiDrafted && <p className="notice warn small">Drafted by AI. A competent person must check it against the site before it is used.</p>}
        {state?.error && <p className="notice bad">{state.error}</p>}
        <button className="btn primary" disabled={saving}>{saving ? "Saving…" : "Save SWMS"}</button>
      </form>

      <section className="card">
        <h2>Draft with Claude</h2>
        {!aiReady ? (
          <p className="muted">Add your Anthropic API key in <a href="/app/settings">Settings</a> to draft SWMS from job details.</p>
        ) : (
          <>
            <p className="muted small">Uses the job, work type and your notes. It replaces the text on the left.</p>
            <div className="field">
              <label htmlFor="notes">Site notes</label>
              <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 160 }}
                placeholder="Two-storey, 22° pitch, Colorbond over old tiles, power lines on the street side, scaffold by XYZ, 3 crew, skip bin on driveway…" />
            </div>
            {aiError && <p className="notice bad">{aiError}</p>}
            <button className="btn" onClick={draft} disabled={drafting || (scope === "job" && !jobId)}>{drafting ? "Claude is writing… (up to a minute)" : "Draft SWMS"}</button>
          </>
        )}
      </section>
    </div>
  );
}
