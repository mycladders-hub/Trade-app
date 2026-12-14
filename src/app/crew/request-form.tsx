"use client";

import { useRef, useState, useTransition } from "react";
import { submitRequest, type TapResult } from "@/server/clock-actions";

export default function RequestForm({ today }: { today: string }) {
  const [type, setType] = useState("sick");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<TapResult | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={ref}
      action={(fd) =>
        start(async () => {
          const r = await submitRequest(fd);
          setResult(r);
          if (r.ok) ref.current?.reset();
        })
      }
    >
      <div className="field">
        <label htmlFor="rtype">Type</label>
        <select id="rtype" name="type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="sick">Sick day</option>
          <option value="annual_leave">Annual leave</option>
          <option value="early_finish">Early finish</option>
          <option value="late_start">Late start</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="rdate">Date</label><input id="rdate" name="date" type="date" defaultValue={today} required /></div>
        {type === "annual_leave" && <div className="field" style={{ flex: 1 }}><label htmlFor="rend">Until</label><input id="rend" name="endDate" type="date" /></div>}
        {(type === "early_finish" || type === "late_start") && <div className="field" style={{ flex: 1 }}><label htmlFor="rtime">Time</label><input id="rtime" name="time" type="time" /></div>}
      </div>
      <div className="field"><label htmlFor="rreason">Reason (optional)</label><textarea id="rreason" name="reason" /></div>
      {result && <p className={`notice ${result.ok ? "" : "bad"}`}>{result.ok ? result.message : result.error}</p>}
      <button className="btn" disabled={pending}>Send request</button>
    </form>
  );
}
