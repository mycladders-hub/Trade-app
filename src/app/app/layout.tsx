import Link from "next/link";
import { requireOffice } from "@/lib/auth";
import { logout } from "@/server/auth-actions";

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/app", label: "Today" },
  { href: "/app/timesheets", label: "Timesheets" },
  { href: "/app/schedule", label: "Schedule" },
  { href: "/app/requests", label: "Requests" },
  { href: "/app/jobs", label: "Jobs" },
  { href: "/app/crew", label: "Crew" },
  { href: "/app/swms", label: "SWMS" },
  { href: "/app/incidents", label: "Incidents" },
  { href: "/app/tickets", label: "Tickets" },
  { href: "/app/settings", label: "Settings" },
];

// Modules on the roadmap, shown so the product shape is visible.
const COMING = ["Quotes & estimating", "Takeoffs", "Purchase orders & bills", "Payroll", "HR & inductions", "Projects"];

export default async function OfficeLayout({ children }: { children: React.ReactNode }) {
  const { user, org } = await requireOffice();
  const trialDays = org.trialEndsAt ? Math.ceil((org.trialEndsAt.getTime() - Date.now()) / 86400000) : null;
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">TradeBase</div>
        <div className="org">{org.name}<br />{user.name}</div>
        {NAV.map((n) => <Link key={n.href} href={n.href}>{n.label}</Link>)}
        <Link href="/crew">Crew app ↗</Link>
        <div className="section">Coming</div>
        {COMING.map((c) => <span key={c} className="soon" style={{ display: "block", padding: "0.3rem 0.6rem", fontSize: "0.85rem" }}>{c}</span>)}
        <form action={logout} style={{ marginTop: "1rem" }}><button className="btn small">Log out</button></form>
      </nav>
      <div className="main">
        {org.subscriptionStatus === "trialing" && trialDays !== null && (
          <p className="notice small" style={{ marginBottom: "1rem" }}>
            Free trial: {trialDays > 0 ? `${trialDays} days left` : "ended"}. Crew log in at <strong>/c/{org.slug}</strong>.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
