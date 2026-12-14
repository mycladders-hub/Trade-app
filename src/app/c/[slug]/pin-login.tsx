"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { crewLogin } from "@/server/auth-actions";

export default function CrewPinLogin({ slug, crew }: { slug: string; crew: { id: string; name: string }[] }) {
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  const [pin, setPin] = useState("");
  const [state, action, pending] = useActionState(crewLogin, undefined);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.error) setPin("");
  }, [state]);

  if (!who) {
    return (
      <div>
        <h1>Who are you?</h1>
        <div className="name-list">
          {crew.map((c) => (
            <button key={c.id} onClick={() => setWho(c)}>{c.name}</button>
          ))}
          {crew.length === 0 && <p className="muted">No crew set up yet. Ask the office to add you.</p>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <button className="btn small" onClick={() => { setWho(null); setPin(""); }}>← Not {who.name.split(" ")[0]}?</button>
      <h1 style={{ marginTop: "1rem" }}>Hi {who.name.split(" ")[0]}, enter your PIN</h1>
      <form ref={formRef} action={action}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="userId" value={who.id} />
        <input type="hidden" name="pin" value={pin} />
      </form>
      <div className="pin-dots" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? "full" : ""} />)}
      </div>
      {state?.error && <p className="notice bad" style={{ textAlign: "center" }}>{state.error}</p>}
      <div className="pinpad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].map((k, i) => (
            <button
              key={i}
              disabled={pending || (k === "OK" && pin.length < 4)}
              aria-label={k === "⌫" ? "Delete" : k}
              style={k === "OK" ? { background: "var(--brand)", color: "#fff", fontWeight: 700 } : undefined}
              onClick={() => {
                if (k === "OK") formRef.current?.requestSubmit();
                else setPin((p) => (k === "⌫" ? p.slice(0, -1) : p.length < 8 ? p + k : p));
              }}
            >
              {k}
            </button>
          ))}
      </div>
    </div>
  );
}
