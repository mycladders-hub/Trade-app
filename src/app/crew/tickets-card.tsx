"use client";

import { useRef, useState, useTransition } from "react";
import { addMyTicket, deleteMyTicket } from "@/server/safety-actions";
import type { TapResult } from "@/server/clock-actions";
import { TICKET_KINDS } from "@/lib/safety";

type Row = { id: string; label: string; number: string | null; expiresOn: string | null; state: "expired" | "soon" | "ok" | "none"; verified: boolean };

const PILL = { expired: ["expired", "bad"], soon: ["expiring soon", "warn"], ok: ["current", "good"], none: ["no expiry", ""] } as const;

export default function TicketsCard({ rows }: { rows: Row[] }) {
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState("white_card");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<TapResult | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  return (
    <>
      {rows.length === 0 && <p className="muted">No tickets added yet.</p>}
      {rows.map((t) => (
        <div key={t.id} className="row spread" style={{ padding: "0.35rem 0" }}>
          <div>
            <strong>{t.label}</strong>
            <div className="muted small">{[t.number, t.expiresOn && `expires ${t.expiresOn}`].filter(Boolean).join(" · ")}</div>
          </div>
          <div className="row" style={{ gap: "0.35rem" }}>
            <span className={`pill ${PILL[t.state][1]}`}>{PILL[t.state][0]}</span>
            {!t.verified && (
              <form action={deleteMyTicket}>
                <input type="hidden" name="id" value={t.id} />
                <button className="btn small" aria-label={`Remove ${t.label}`}>×</button>
              </form>
            )}
          </div>
        </div>
      ))}
      {result?.ok && <p className="notice">{result.message}</p>}
      {!adding ? (
        <button className="btn" style={{ marginTop: "0.5rem" }} onClick={() => { setResult(null); setAdding(true); }}>+ Add a ticket</button>
      ) : (
        <form
          ref={ref}
          style={{ marginTop: "0.75rem" }}
          action={(fd) =>
            start(async () => {
              const r = await addMyTicket(fd);
              setResult(r);
              if (r.ok) {
                ref.current?.reset();
                setAdding(false);
              }
            })
          }
        >
          <div className="field">
            <label htmlFor="tkind">Ticket</label>
            <select id="tkind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(TICKET_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          {kind === "other" && <div className="field"><label htmlFor="tname">Name</label><input id="tname" name="name" required /></div>}
          <div className="row">
            <div className="field" style={{ flex: 1 }}><label htmlFor="tnum">Number</label><input id="tnum" name="number" /></div>
            {TICKET_KINDS[kind]?.expires && <div className="field" style={{ flex: 1 }}><label htmlFor="texp">Expires</label><input id="texp" name="expiresOn" type="date" /></div>}
          </div>
          <div className="field"><label htmlFor="tphoto">Photo of the card</label><input id="tphoto" name="photo" type="file" accept="image/*" capture="environment" /></div>
          {result && !result.ok && <p className="notice bad">{result.error}</p>}
          <div className="row">
            <button className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save ticket"}</button>
            <button type="button" className="btn" onClick={() => setAdding(false)} disabled={pending}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}
