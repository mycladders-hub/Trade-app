import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { EXPIRY_WARNING_DAYS, TICKET_KINDS, expiryState, ticketLabel } from "@/lib/safety";
import { localDate } from "@/lib/time";
import { orgCrew } from "@/server/queries";
import { deleteTicket, saveTicket, verifyTicket } from "@/server/safety-actions";
import ActionForm from "@/components/action-form";

const PILL = { expired: ["expired", "bad"], soon: ["expiring soon", "warn"], ok: ["current", "good"], none: ["no expiry", ""] } as const;

export default async function TicketsPage() {
  const { org } = await requireOffice();
  const db = await getDb();
  const today = localDate(new Date(), org.timezone);
  const [crew, tickets] = await Promise.all([
    orgCrew(org.id),
    db.select().from(schema.tickets).where(eq(schema.tickets.orgId, org.id)).orderBy(asc(schema.tickets.expiresOn)),
  ]);
  const active = new Set(crew.map((c) => c.id));
  const mine = tickets.filter((t) => active.has(t.userId));
  const needsLook = mine.filter((t) => ["expired", "soon"].includes(expiryState(t.expiresOn, today)));
  const unverified = mine.filter((t) => !t.verifiedAt);

  return (
    <>
      <div className="topbar"><h1>Licences &amp; tickets</h1></div>
      <div className="grid grid-4" style={{ marginBottom: "1rem" }}>
        <div className="card stat"><div className="num">{needsLook.length}</div><div className="label">Expired or expiring in {EXPIRY_WARNING_DAYS} days</div></div>
        <div className="card stat"><div className="num">{unverified.length}</div><div className="label">Added by crew, not checked yet</div></div>
        <div className="card stat"><div className="num">{crew.filter((c) => !mine.some((t) => t.userId === c.id && t.kind === "white_card")).length}</div><div className="label">Active people with no white card on file</div></div>
      </div>

      <div className="grid grid-2">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Person</th><th>Ticket</th><th>Expires</th><th></th></tr></thead>
            <tbody>
              {crew.map((c) => {
                const theirs = mine.filter((t) => t.userId === c.id);
                if (!theirs.length) return (
                  <tr key={c.id}><td>{c.name}</td><td colSpan={3} className="muted small">Nothing on file</td></tr>
                );
                return theirs.map((t, n) => {
                  const st = expiryState(t.expiresOn, today);
                  return (
                    <tr key={t.id}>
                      <td>{n === 0 ? c.name : ""}</td>
                      <td>
                        {ticketLabel(t)}
                        <div className="small muted">
                          {t.number}
                          {t.photo && <> · <a href={`/api/files/${t.photo}`} target="_blank" rel="noreferrer">photo</a></>}
                        </div>
                      </td>
                      <td><span className={`pill ${PILL[st][1]}`}>{t.expiresOn ?? PILL[st][0]}</span>{st !== "none" && st !== "ok" && <div className="small">{PILL[st][0]}</div>}</td>
                      <td className="row" style={{ gap: "0.35rem" }}>
                        {!t.verifiedAt ? (
                          <form action={verifyTicket}><input type="hidden" name="id" value={t.id} /><button className="btn small primary">Checked</button></form>
                        ) : <span className="pill good small">checked</span>}
                        <form action={deleteTicket}><input type="hidden" name="id" value={t.id} /><button className="btn small">Delete</button></form>
                      </td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>

        <section className="card">
          <h2>Add a ticket</h2>
          <p className="small muted">Crew can also add their own from the crew app with a photo of the card. Press &quot;Checked&quot; once you&apos;ve seen it.</p>
          <ActionForm action={saveTicket}>
            <div className="field"><label htmlFor="userId">Person</label>
              <select id="userId" name="userId" required>{crew.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="kind">Ticket</label>
              <select id="kind" name="kind">{Object.entries(TICKET_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="name">Name (if Other)</label><input id="name" name="name" /></div>
            <div className="row">
              <div className="field" style={{ flex: 1 }}><label htmlFor="number">Number</label><input id="number" name="number" /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="expiresOn">Expires (blank if never)</label><input id="expiresOn" name="expiresOn" type="date" /></div>
            </div>
            <div className="field"><label htmlFor="photo">Photo of the card</label><input id="photo" name="photo" type="file" accept="image/*" /></div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
