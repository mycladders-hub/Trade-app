"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signup } from "@/server/auth-actions";

export default function SignupPage() {
  const [state, action, pending] = useActionState(signup, undefined);
  return (
    <main className="center-box card">
      <h1>Start your free trial</h1>
      <p className="muted">14 days free. No card needed.</p>
      <form action={action}>
        <div className="field"><label htmlFor="business">Business name</label><input id="business" name="business" required /></div>
        <div className="field"><label htmlFor="name">Your name</label><input id="name" name="name" required /></div>
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required /></div>
        <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" minLength={10} required /></div>
        {state?.error && <p className="notice bad">{state.error}</p>}
        <button className="btn primary big" disabled={pending}>{pending ? "Creating…" : "Create account"}</button>
      </form>
      <p className="small muted" style={{ marginTop: "1rem" }}>Already have an account? <Link href="/login">Log in</Link></p>
    </main>
  );
}
