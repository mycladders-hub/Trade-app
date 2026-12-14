"use client";

import { useState, useTransition } from "react";
import { recordTap, signSwms, type TapResult } from "@/server/clock-actions";

type JobOption = {
  id: string;
  label: string;
  lat: number | null;
  lng: number | null;
  booked: boolean;
  swms: { id: string; title: string; content: string | null; link: string | null } | null;
};

type Pos = { lat: number; lng: number; accuracy: number } | null;

function getPosition(): Promise<Pos> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

export default function ClockPanel({
  state,
  jobs,
  defaultJobId,
  requirePhoto,
}: {
  state: "off" | "on" | "smoko";
  jobs: JobOption[];
  defaultJobId: string;
  geofence: number;
  requirePhoto: boolean;
}) {
  const [jobId, setJobId] = useState(defaultJobId || jobs[0]?.id || "");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<TapResult | null>(null);
  const [askReason, setAskReason] = useState<{ type: string; message: string } | null>(null);
  const [reason, setReason] = useState("");
  const [clockingOff, setClockingOff] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [signName, setSignName] = useState("");

  const job = jobs.find((j) => j.id === jobId);
  const swmsBlocking = (state === "off" || switching) && job?.swms;

  async function tap(type: string, extra: Record<string, string | File | null> = {}) {
    setResult(null);
    start(async () => {
      const pos = await getPosition();
      const fd = new FormData();
      fd.set("type", type);
      if (jobId) fd.set("jobId", jobId);
      if (pos) {
        fd.set("lat", String(pos.lat));
        fd.set("lng", String(pos.lng));
        fd.set("accuracy", String(pos.accuracy));
      }
      if (reason) fd.set("reason", reason);
      if (photo && type === "clock_on") fd.set("photo", photo);
      for (const [k, v] of Object.entries(extra)) if (v) fd.set(k, v);
      const r = await recordTap(fd);
      if (!r.ok && r.needReason) {
        setAskReason({ type, message: r.error });
        return;
      }
      setResult(r);
      if (r.ok) {
        setAskReason(null);
        setReason("");
        setClockingOff(false);
        setSwitching(false);
        setPhoto(null);
      }
    });
  }

  function sign() {
    start(async () => {
      const fd = new FormData();
      fd.set("jobId", jobId);
      fd.set("signedAs", signName);
      setResult(await signSwms(fd));
    });
  }

  const jobPicker = (
    <div className="field">
      <label htmlFor="job">Job</label>
      <select id="job" value={jobId} onChange={(e) => setJobId(e.target.value)}>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>{j.booked ? "★ " : ""}{j.label}</option>
        ))}
      </select>
    </div>
  );

  return (
    <section className="card stack">
      {result && <p className={`notice ${result.ok ? "" : "bad"}`}>{result.ok ? result.message : result.error}</p>}

      {askReason && (
        <div className="notice warn">
          <p><strong>{askReason.message}</strong></p>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. picking up materials at Stratco" />
          <div className="row" style={{ marginTop: "0.5rem" }}>
            <button className="btn primary" disabled={!reason.trim() || pending} onClick={() => tap(askReason.type, askReason.type === "clock_off" ? lastOffExtras : {})}>Submit</button>
            <button className="btn" onClick={() => setAskReason(null)}>Cancel</button>
          </div>
        </div>
      )}

      {state === "off" && !askReason && (
        <>
          {jobPicker}
          {swmsBlocking ? (
            <SwmsBox swms={job!.swms!} name={signName} setName={setSignName} onSign={sign} pending={pending} />
          ) : (
            <>
              <div className="field">
                <label htmlFor="photo">Site photo{requirePhoto ? "" : " (optional)"}</label>
                <input id="photo" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
              </div>
              <button className="btn primary big" disabled={pending || !jobId || (requirePhoto && !photo)} onClick={() => tap("clock_on")}>
                {pending ? "Getting location…" : "Clock on"}
              </button>
            </>
          )}
        </>
      )}

      {state === "on" && !askReason && !clockingOff && !switching && (
        <>
          <button className="btn big" disabled={pending} onClick={() => tap("smoko_start")}>Start smoko</button>
          <button className="btn big" disabled={pending} onClick={() => setSwitching(true)}>Switch job</button>
          <button className="btn danger big" disabled={pending} onClick={() => setClockingOff(true)}>Clock off</button>
        </>
      )}

      {state === "smoko" && !askReason && !clockingOff && (
        <>
          <button className="btn primary big" disabled={pending} onClick={() => tap("smoko_end")}>Back to work</button>
          <button className="btn danger big" disabled={pending} onClick={() => setClockingOff(true)}>Clock off</button>
        </>
      )}

      {switching && !askReason && (
        <>
          {jobPicker}
          {swmsBlocking ? (
            <SwmsBox swms={job!.swms!} name={signName} setName={setSignName} onSign={sign} pending={pending} />
          ) : (
            <button className="btn primary big" disabled={pending} onClick={() => tap("switch")}>Switch to this job</button>
          )}
          <button className="btn" onClick={() => setSwitching(false)}>Cancel</button>
        </>
      )}

      {clockingOff && !askReason && <ClockOffForm pending={pending} onCancel={() => setClockingOff(false)} onSubmit={(x) => { lastOffExtras = x; tap("clock_off", x); }} />}
    </section>
  );
}

// Remembered so a "say why you're off site" retry keeps the clock-off answers.
let lastOffExtras: Record<string, string | File | null> = {};

function ClockOffForm({ pending, onCancel, onSubmit }: { pending: boolean; onCancel: () => void; onSubmit: (x: Record<string, string | File | null>) => void }) {
  const [blowOff, setBlowOff] = useState("");
  const [cleanUp, setCleanUp] = useState("");
  const [comment, setComment] = useState("");
  const [cleanPhoto, setCleanPhoto] = useState<File | null>(null);
  const yn = (v: string, set: (s: string) => void, name: string) => (
    <div className="row">
      {["yes", "no"].map((o) => (
        <label key={o} className="row" style={{ fontWeight: 400 }}>
          <input type="radio" name={name} checked={v === o} onChange={() => set(o)} /> {o === "yes" ? "Yes" : "No"}
        </label>
      ))}
    </div>
  );
  return (
    <div className="stack">
      <div><label>Roof and gutters blown off?</label>{yn(blowOff, setBlowOff, "blowOff")}</div>
      <div><label>Site cleaned up?</label>{yn(cleanUp, setCleanUp, "cleanUp")}</div>
      <div className="field">
        <label htmlFor="cleanPhoto">Clean-up photo (optional)</label>
        <input id="cleanPhoto" type="file" accept="image/*" capture="environment" onChange={(e) => setCleanPhoto(e.target.files?.[0] ?? null)} />
      </div>
      <div className="field">
        <label htmlFor="comment">Notes for the office (optional)</label>
        <textarea id="comment" value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      <button className="btn danger big" disabled={pending || !blowOff || !cleanUp} onClick={() => onSubmit({ blowOff, cleanUp, comment, cleanUpPhoto: cleanPhoto })}>
        {pending ? "Getting location…" : "Clock off"}
      </button>
      <button className="btn" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function SwmsBox({ swms, name, setName, onSign, pending }: { swms: NonNullable<JobOption["swms"]>; name: string; setName: (s: string) => void; onSign: () => void; pending: boolean }) {
  return (
    <div className="notice warn stack">
      <strong>Read and sign the SWMS before starting: {swms.title}</strong>
      {swms.link && <a href={swms.link} target="_blank" rel="noreferrer">Open the SWMS document</a>}
      {swms.content && <div style={{ maxHeight: 260, overflow: "auto", whiteSpace: "pre-wrap", background: "#fff", padding: "0.6rem", borderRadius: 8 }}>{swms.content}</div>}
      <label htmlFor="signName">Type your full name to confirm you have read and understood it</label>
      <input id="signName" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn primary" disabled={pending || name.trim().length < 3} onClick={onSign}>Sign SWMS</button>
    </div>
  );
}
