import Link from "next/link";
import { requireOffice } from "@/lib/auth";
import { addDays, formatDay, formatHours, isIsoDate, localDate, weekStart } from "@/lib/time";
import { approvedDays, daySummaries, orgCrew } from "@/server/queries";
import { approveDays } from "@/server/office-actions";

export default async function Timesheets({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { org } = await requireOffice();
  const { week } = await searchParams;
  const start = weekStart(isIsoDate(week) ? week : localDate(new Date(), org.timezone));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const end = dates[6];

  const [crew, days, approvals] = await Promise.all([
    orgCrew(org.id, true),
    daySummaries(org.id, start, end),
    approvedDays(org.id, start, end),
  ]);
  const approved = new Set(approvals.map((a) => `${a.userId}|${a.workDate}`));
  const people = crew.filter((c) => c.active || dates.some((d) => days.has(`${c.id}|${d}`)));

  const closedUnapproved: string[] = [];
  for (const c of people) for (const d of dates) {
    const s = days.get(`${c.id}|${d}`);
    if (s && !s.open && !approved.has(`${c.id}|${d}`)) closedUnapproved.push(`${c.id}|${d}`);
  }

  return (
    <>
      <div className="topbar">
        <h1>Timesheets</h1>
        <div className="row">
          <Link className="btn small" href={`?week=${addDays(start, -7)}`}>← Prev</Link>
          <strong>{formatDay(start)} – {formatDay(end)}</strong>
          <Link className="btn small" href={`?week=${addDays(start, 7)}`}>Next →</Link>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              {dates.map((d) => <th key={d} className="num">{formatDay(d)}</th>)}
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {people.map((c) => {
              let total = 0;
              return (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  {dates.map((d) => {
                    const s = days.get(`${c.id}|${d}`);
                    if (!s) return <td key={d} className="num muted">—</td>;
                    total += s.workedMinutes;
                    const isApproved = approved.has(`${c.id}|${d}`);
                    const offSite = s.events.some((e) => e.locationFlag === "off_site");
                    return (
                      <td key={d} className="num">
                        <Link href={`/app/timesheets/${c.id}/${d}`}>{formatHours(s.workedMinutes)}</Link>
                        <div>
                          {s.open ? <span className="pill bad">open</span> : isApproved ? <span className="pill good">✓</span> : <span className="pill">to check</span>}
                          {offSite && <span className="pill warn" title="Has an off-site tap"> !</span>}
                        </div>
                      </td>
                    );
                  })}
                  <td className="num"><strong>{formatHours(total)}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="row" style={{ marginTop: "1rem" }}>
        <form action={approveDays}>
          {closedUnapproved.map((k) => <input key={k} type="hidden" name="day" value={k} />)}
          <button className="btn primary" disabled={closedUnapproved.length === 0}>
            Approve all closed days ({closedUnapproved.length})
          </button>
        </form>
        <a className="btn" href={`/api/export/timesheets?from=${start}&to=${end}`}>Download CSV (approved)</a>
        <Link className="btn" href={`/app/settings#xero`}>Send to Xero Payroll</Link>
      </div>
      <p className="muted small" style={{ marginTop: "0.5rem" }}>
        Open days have a clock-on without a clock-off. Open the day to add the missing tap before approving.
      </p>
    </>
  );
}
