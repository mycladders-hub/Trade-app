"use client";

import { useRef, useState, useTransition } from "react";
import { reportIncident } from "@/server/safety-actions";
import type { TapResult } from "@/server/clock-actions";
import { INCIDENT_TYPES, TREATMENTS } from "@/lib/safety";

function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });
}

export default function IncidentForm({
  today,
  now,
  jobs,
  defaultJobId,
}: {
  today: string;
  now: string;
  jobs: { id: string; label: string }[];
  defaultJobId: string;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("near_miss");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<TapResult | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  if (!open) {
    return (
      <>
        {result?.ok && <p className="notice">{result.message}</p>}
        <button className="btn big" onClick={() => { setResult(null); setOpen(true); }}>Report an incident or hazard</button>
      </>
    );
  }

  return (
    <form
      ref={ref}
      action={(fd) =>
        start(async () => {
          const pos = await getPosition();
          if (pos) {
            fd.set("lat", String(pos.lat));
            fd.set("lng", String(pos.lng));
          }
          const r = await reportIncident(fd);
          setResult(r);
          if (r.ok) {
            ref.current?.reset();
            setOpen(false);
          }
        })
      }
    >
      {type === "injury" && (
        <p className="notice bad small">
          If someone is badly hurt, call 000 first. For a serious injury or a dangerous incident (like a fall
          from height or contact with power lines) tell the office straight away by phone and leave the area as it is.
        </p>
      )}
      <div className="field">
        <label htmlFor="itype">What happened?</label>
        <select id="itype" name="type" value={type} onChange={(e) => setType(e.target.value)}>
          {Object.entries(INCIDENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="idate">Date</label><input id="idate" name="date" type="date" defaultValue={today} max={today} required /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="itime">Time</label><input id="itime" name="time" type="time" defaultValue={now} required /></div>
      </div>
      <div className="field">
        <label htmlFor="ijob">Job</label>
        <select id="ijob" name="jobId" defaultValue={defaultJobId}>
          <option value="">Not on a job</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
        </select>
      </div>
      {type === "injury" && (
        <div className="field">
          <label htmlFor="itreat">Treatment</label>
          <select id="itreat" name="treatment" defaultValue="first_aid">
            {Object.entries(TREATMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      )}
      <div className="field"><label htmlFor="ipeople">Who was involved?</label><input id="ipeople" name="peopleInvolved" placeholder="Names" /></div>
      <div className="field"><label htmlFor="idesc">What happened? Be specific.</label><textarea id="idesc" name="description" required style={{ minHeight: 110 }} /></div>
      <div className="field"><label htmlFor="iaction">What was done about it?</label><textarea id="iaction" name="actionTaken" placeholder="e.g. area taped off, ladder tagged out" /></div>
      <div className="field"><label htmlFor="iwit">Witnesses</label><input id="iwit" name="witnesses" /></div>
      <div className="field"><label htmlFor="iphoto">Photo</label><input id="iphoto" name="photo" type="file" accept="image/*" capture="environment" /></div>
      {result && !result.ok && <p className="notice bad">{result.error}</p>}
      <div className="row">
        <button className="btn primary" disabled={pending}>{pending ? "Sending…" : "Send report"}</button>
        <button type="button" className="btn" onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}
