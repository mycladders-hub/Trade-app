import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { decideRequest } from "@/server/office-actions";

export default async function RequestsPage() {
  const { org } = await requireOffice();
  const db = await getDb();
  const rows = await db
    .select({ r: schema.leaveRequests, name: schema.users.name })
    .from(schema.leaveRequests)
    .innerJoin(schema.users, eq(schema.leaveRequests.userId, schema.users.id))
    .where(eq(schema.leaveRequests.orgId, org.id))
    .orderBy(desc(schema.leaveRequests.createdAt))
    .limit(200);
  const pending = rows.filter((x) => x.r.status === "pending");
  const decided = rows.filter((x) => x.r.status !== "pending");

  const Row = ({ x, actions }: { x: (typeof rows)[number]; actions: boolean }) => (
    <tr>
      <td>{x.name}</td>
      <td>{x.r.type.replace("_", " ")}</td>
      <td>{x.r.date}{x.r.endDate ? ` → ${x.r.endDate}` : ""}{x.r.time ? ` · ${x.r.time}` : ""}</td>
      <td className="small">{x.r.reason}</td>
      <td>
        {actions ? (
          <form action={decideRequest} className="row">
            <input type="hidden" name="id" value={x.r.id} />
            <button className="btn small primary" name="decision" value="approved">Approve</button>
            <button className="btn small" name="decision" value="declined">Decline</button>
          </form>
        ) : (
          <span className={`pill ${x.r.status === "approved" ? "good" : "bad"}`}>{x.r.status}</span>
        )}
      </td>
    </tr>
  );

  return (
    <>
      <div className="topbar"><h1>Requests</h1></div>
      <h2>Waiting ({pending.length})</h2>
      <div className="table-wrap" style={{ marginBottom: "1.5rem" }}>
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>When</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {pending.map((x) => <Row key={x.r.id} x={x} actions />)}
            {pending.length === 0 && <tr><td colSpan={5} className="muted">Nothing waiting.</td></tr>}
          </tbody>
        </table>
      </div>
      <h2>Decided</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>When</th><th>Reason</th><th></th></tr></thead>
          <tbody>{decided.map((x) => <Row key={x.r.id} x={x} actions={false} />)}</tbody>
        </table>
      </div>
    </>
  );
}
