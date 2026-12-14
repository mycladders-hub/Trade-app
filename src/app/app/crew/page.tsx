import Link from "next/link";
import { requireOffice } from "@/lib/auth";
import { orgCrew } from "@/server/queries";
import { saveCrew } from "@/server/office-actions";
import ActionForm from "@/components/action-form";
import type { User } from "@/db/schema";

export default async function CrewPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { org } = await requireOffice();
  const { edit } = await searchParams;
  const crew = await orgCrew(org.id, true);
  const editing = edit ? crew.find((c) => c.id === edit) : undefined;

  return (
    <>
      <div className="topbar"><h1>Crew</h1><span className="muted small">Crew log in at <strong>/c/{org.slug}</strong> with their PIN</span></div>
      <div className="grid grid-2">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Role</th><th>Login</th><th></th></tr></thead>
            <tbody>
              {crew.map((c) => (
                <tr key={c.id} style={c.active ? undefined : { opacity: 0.5 }}>
                  <td>{c.name}{!c.active && " (inactive)"}<div className="small muted">{c.phone}</div></td>
                  <td><span className="pill">{c.role}</span></td>
                  <td className="small">{[c.pinHash && "PIN", c.passwordHash && c.email].filter(Boolean).join(" · ")}</td>
                  <td><Link className="btn small" href={`?edit=${c.id}`}>Edit</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section className="card">
          <h2>{editing ? `Edit ${editing.name}` : "Add a person"}</h2>
          <CrewForm key={editing?.id ?? "new"} u={editing} />
          {editing && <p style={{ marginTop: "0.5rem" }}><Link href="/app/crew">+ Add someone new instead</Link></p>}
        </section>
      </div>
    </>
  );
}

function CrewForm({ u }: { u?: User }) {
  return (
    <ActionForm action={saveCrew}>
      {u && <input type="hidden" name="id" value={u.id} />}
      <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" defaultValue={u?.name} required /></div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="role">Role</label>
          <select id="role" name="role" defaultValue={u?.role ?? "crew"}>
            <option value="crew">Crew</option><option value="supervisor">Supervisor (office)</option>
            <option value="admin">Admin (office)</option>{u?.role === "owner" && <option value="owner">Owner</option>}
          </select>
        </div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="pin">{u?.pinHash ? "New PIN (blank = keep)" : "PIN (4–8 digits)"}</label><input id="pin" name="pin" inputMode="numeric" pattern="\d{4,8}" autoComplete="off" /></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label htmlFor="phone">Mobile</label><input id="phone" name="phone" defaultValue={u?.phone ?? ""} /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="payRate">Pay rate $/hr</label><input id="payRate" name="payRate" type="number" step="0.01" defaultValue={u?.payRateCents != null ? (u.payRateCents / 100).toFixed(2) : ""} /></div>
      </div>
      <details style={{ marginBottom: "0.85rem" }}>
        <summary className="small">Office login (email + password)</summary>
        <div className="field" style={{ marginTop: "0.5rem" }}><label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={u?.email ?? ""} /></div>
        <div className="field"><label htmlFor="password">{u?.passwordHash ? "New password (blank = keep)" : "Password"}</label><input id="password" name="password" type="password" autoComplete="new-password" /></div>
      </details>
      <div className="field"><label className="row" style={{ fontWeight: 400 }}><input type="checkbox" name="active" defaultChecked={u?.active ?? true} /> Active</label></div>
    </ActionForm>
  );
}
