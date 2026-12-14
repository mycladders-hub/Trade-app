import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { listEarningsRates, listEmployees, xeroConfigured, type XeroEarningsRate, type XeroEmployee } from "@/lib/xero";
import { addDays, localDate, weekStart } from "@/lib/time";
import { orgCrew } from "@/server/queries";
import { saveAnthropicKey, saveSettings } from "@/server/office-actions";
import { disconnect, importServiceM8Jobs, pushToXero, saveServiceM8Key, saveXeroMapping } from "@/server/integration-actions";
import ActionForm from "@/components/action-form";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ xero?: string }> }) {
  const { org } = await requireAdmin();
  const { xero: xeroMsg } = await searchParams;
  const db = await getDb();
  const ints = await db.select().from(schema.integrations).where(eq(schema.integrations.orgId, org.id));
  const xero = ints.find((i) => i.provider === "xero");
  const sm8 = ints.find((i) => i.provider === "servicem8");
  const crew = await orgCrew(org.id, true);

  let employees: XeroEmployee[] = [];
  let rates: XeroEarningsRate[] = [];
  let xeroError = "";
  if (xero) {
    try {
      [employees, rates] = await Promise.all([listEmployees(org.id), listEarningsRates(org.id)]);
    } catch (e) {
      xeroError = (e as Error).message;
    }
  }
  const lastWeek = addDays(weekStart(localDate(new Date(), org.timezone)), -7);
  const guess = (name: string, email: string | null) =>
    employees.find((e) => (email && e.Email?.toLowerCase() === email) || `${e.FirstName} ${e.LastName}`.toLowerCase() === name.toLowerCase())?.EmployeeID ?? "";

  return (
    <>
      <div className="topbar"><h1>Settings</h1></div>
      <div className="grid grid-2">
        <section className="card">
          <h2>Business & clock-on rules</h2>
          <ActionForm action={saveSettings}>
            <div className="field"><label htmlFor="name">Business name</label><input id="name" name="name" defaultValue={org.name} /></div>
            <div className="field"><label htmlFor="timezone">Timezone</label><input id="timezone" name="timezone" defaultValue={org.timezone} /></div>
            <div className="row">
              <div className="field" style={{ flex: 1 }}><label htmlFor="geo">On-site radius (m)</label><input id="geo" name="geofenceMetres" type="number" defaultValue={org.geofenceMetres} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="late">Late after (min)</label><input id="late" name="lateGraceMinutes" type="number" defaultValue={org.lateGraceMinutes} /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="smoko">Smoko (min)</label><input id="smoko" name="smokoMinutes" type="number" defaultValue={org.smokoMinutes} /></div>
            </div>
            <div className="field"><label className="row" style={{ fontWeight: 400 }}><input type="checkbox" name="requireSwmsSignoff" defaultChecked={org.requireSwmsSignoff} /> Crew must sign the SWMS before clocking on to a job</label></div>
            <div className="field"><label className="row" style={{ fontWeight: 400 }}><input type="checkbox" name="requirePhotoOnClockOn" defaultChecked={org.requirePhotoOnClockOn} /> Site photo required to clock on</label></div>
          </ActionForm>
          <p className="small muted" style={{ marginTop: "1rem" }}>Crew login link: <strong>/c/{org.slug}</strong></p>
        </section>

        <section className="card">
          <h2>AI (Claude)</h2>
          <p className="small muted">Uses your own Anthropic API key, so your data stays under your account and you pay Anthropic directly for usage. Get a key at console.anthropic.com. It is stored encrypted.</p>
          <p>Status: {org.anthropicKeyEnc ? <span className="pill good">key saved</span> : <span className="pill">not set</span>}</p>
          <ActionForm action={saveAnthropicKey} submit="Save key">
            <div className="field"><label htmlFor="apiKey">Anthropic API key</label><input id="apiKey" name="apiKey" type="password" placeholder="sk-ant-…" autoComplete="off" /></div>
          </ActionForm>
          {org.anthropicKeyEnc && (
            <ActionForm action={saveAnthropicKey} submit="Remove key"><input type="hidden" name="remove" value="1" /></ActionForm>
          )}
        </section>

        <section className="card" id="servicem8">
          <h2>ServiceM8</h2>
          {sm8 ? (
            <>
              <p><span className="pill good">connected</span></p>
              <ActionForm action={importServiceM8Jobs} submit="Import open jobs now">
                <p className="small muted">Adds or updates quotes and work orders by job number. Locations you set by hand are kept.</p>
              </ActionForm>
              <form action={disconnect} style={{ marginTop: "0.5rem" }}><input type="hidden" name="provider" value="servicem8" /><button className="btn small">Disconnect</button></form>
            </>
          ) : (
            <ActionForm action={saveServiceM8Key} submit="Connect">
              <div className="field"><label htmlFor="sm8key">API key (ServiceM8 → Settings → API Keys)</label><input id="sm8key" name="apiKey" type="password" autoComplete="off" /></div>
            </ActionForm>
          )}
        </section>

        <section className="card" id="xero">
          <h2>Xero Payroll</h2>
          {xeroMsg && <p className={`notice ${xeroMsg === "connected" ? "" : "bad"}`}>{xeroMsg === "connected" ? "Xero connected." : xeroMsg}</p>}
          {!xero ? (
            xeroConfigured() ? (
              <a className="btn primary" href="/api/integrations/xero/connect">Connect Xero</a>
            ) : (
              <p className="muted small">Set XERO_CLIENT_ID and XERO_CLIENT_SECRET on the server to turn this on.</p>
            )
          ) : (
            <>
              <p><span className="pill good">connected</span> {xero.tenantName}</p>
              {xeroError && <p className="notice bad small">{xeroError}</p>}
              <h3>Match people to Xero employees</h3>
              <ActionForm action={saveXeroMapping}>
                <div className="field"><label htmlFor="rate">Earnings rate for ordinary hours</label>
                  <select id="rate" name="earningsRateId" defaultValue={xero.settings?.earningsRateId ?? ""}>
                    <option value="">Choose…</option>
                    {rates.map((r) => <option key={r.EarningsRateID} value={r.EarningsRateID}>{r.Name}</option>)}
                  </select>
                </div>
                {crew.filter((c) => c.active).map((c) => (
                  <div className="field" key={c.id}><label htmlFor={`emp_${c.id}`}>{c.name}</label>
                    <select id={`emp_${c.id}`} name={`emp_${c.id}`} defaultValue={c.xeroEmployeeId ?? guess(c.name, c.email)}>
                      <option value="">Not paid through Xero</option>
                      {employees.map((e) => <option key={e.EmployeeID} value={e.EmployeeID}>{e.FirstName} {e.LastName}</option>)}
                    </select>
                  </div>
                ))}
              </ActionForm>
              <h3 style={{ marginTop: "1rem" }}>Send approved hours</h3>
              <ActionForm action={pushToXero} submit="Send to Xero as draft timesheets">
                <p className="small muted">The dates must match your pay calendar in Xero. Timesheets arrive as drafts for you to check.</p>
                <div className="row">
                  <div className="field" style={{ flex: 1 }}><label htmlFor="start">Pay period start</label><input id="start" name="start" type="date" defaultValue={lastWeek} /></div>
                  <div className="field" style={{ flex: 1 }}><label htmlFor="end">End</label><input id="end" name="end" type="date" defaultValue={addDays(lastWeek, 6)} /></div>
                </div>
              </ActionForm>
              <form action={disconnect} style={{ marginTop: "0.5rem" }}><input type="hidden" name="provider" value="xero" /><button className="btn small">Disconnect</button></form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
