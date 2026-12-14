import Link from "next/link";
import { getSession, OFFICE_ROLES, type Role } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function Home() {
  const s = await getSession();
  if (s) redirect(OFFICE_ROLES.includes(s.user.role as Role) ? "/app" : "/crew");

  return (
    <main className="hero">
      <h1>Run your trade crew from one app.</h1>
      <p className="muted" style={{ fontSize: "1.15rem", maxWidth: 640 }}>
        Clock on with GPS checks, SWMS sign-off, timesheets that flow into payroll, scheduling,
        leave requests, and an AI assistant that works on your own data.
      </p>
      <div className="row" style={{ margin: "1.5rem 0 3rem" }}>
        <Link className="btn primary" href="/signup">Start free trial</Link>
        <Link className="btn" href="/login">Log in</Link>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h2>Crew app</h2>
          <p>PIN login on any phone. Clock on, smoko, switch jobs and clock off. GPS checks distance from the job; off-site taps need a reason.</p>
        </div>
        <div className="card">
          <h2>Safety</h2>
          <p>SWMS per job or per work type, signed before the first clock-on. Claude drafts SWMS from the job details.</p>
        </div>
        <div className="card">
          <h2>Timesheets → payroll</h2>
          <p>Hours per person per job, approved by the office, then exported to Xero Payroll or CSV.</p>
        </div>
        <div className="card">
          <h2>Schedule & requests</h2>
          <p>Book crew on jobs by day. Sick days, leave and early finishes come in from the crew app for approval.</p>
        </div>
      </div>

      <div className="card" style={{ marginTop: "2rem" }}>
        <div className="row spread">
          <div>
            <h2>Simple monthly pricing</h2>
            <p className="muted">Per business, unlimited office users. Trial is free for 14 days.</p>
          </div>
          <div className="row">
            <div><div className="price">$99</div><div className="muted small">Starter · up to 10 crew</div></div>
            <div style={{ width: 24 }} />
            <div><div className="price">$249</div><div className="muted small">Pro · unlimited crew + AI</div></div>
          </div>
        </div>
      </div>
    </main>
  );
}
