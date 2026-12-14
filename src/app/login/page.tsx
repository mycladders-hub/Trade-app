"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { officeLogin } from "@/server/auth-actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(officeLogin, undefined);
  const router = useRouter();
  return (
    <main className="center-box">
      <div className="card">
        <h1>Office login</h1>
        <form action={action}>
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
          {state?.error && <p className="notice bad">{state.error}</p>}
          <button className="btn primary big" disabled={pending}>{pending ? "Logging in…" : "Log in"}</button>
        </form>
      </div>
      <div className="card" style={{ marginTop: "1rem" }}>
        <h2>Crew</h2>
        <p className="muted small">Enter your company code (your boss has it) to log in with your PIN.</p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const code = new FormData(e.currentTarget).get("code");
            if (code) router.push(`/c/${String(code).trim().toLowerCase()}`);
          }}
        >
          <input name="code" placeholder="e.g. mycladders" style={{ flex: 1 }} aria-label="Company code" />
          <button className="btn">Go</button>
        </form>
      </div>
      <p className="small muted" style={{ marginTop: "1rem" }}>New business? <Link href="/signup">Start a free trial</Link></p>
    </main>
  );
}
