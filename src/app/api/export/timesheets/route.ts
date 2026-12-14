import { getSession, OFFICE_ROLES, type Role } from "@/lib/auth";
import { isIsoDate, localTime } from "@/lib/time";
import { approvedDays, daySummaries, orgCrew, orgJobs } from "@/server/queries";

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  // Quote, and neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Approved hours per person, per day, per job. Ready for payroll or job costing. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || !OFFICE_ROLES.includes(s.user.role as Role)) return new Response("Not allowed", { status: 403 });
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to)) return new Response("from and to dates needed", { status: 400 });

  const [crew, jobs, days, approvals] = await Promise.all([
    orgCrew(s.org.id, true),
    orgJobs(s.org.id),
    daySummaries(s.org.id, from, to),
    approvedDays(s.org.id, from, to),
  ]);
  const ok = new Set(approvals.map((a) => `${a.userId}|${a.workDate}`));

  const lines = [["Date", "Name", "Email", "Job Number", "Job", "Start", "Finish", "Hours", "Break (min)"].join(",")];
  for (const [key, d] of [...days].sort(([a], [b]) => (a.split("|")[1] < b.split("|")[1] ? -1 : 1))) {
    if (!ok.has(key)) continue;
    const [userId, date] = key.split("|");
    const person = crew.find((c) => c.id === userId);
    for (const [jobId, mins] of d.byJob) {
      const job = jobs.find((j) => j.id === jobId);
      lines.push(
        [
          date, person?.name, person?.email, job?.number, job?.name,
          d.firstOn ? localTime(d.firstOn, s.org.timezone) : "",
          d.lastOff ? localTime(d.lastOff, s.org.timezone) : "",
          (mins / 60).toFixed(2), d.breakMinutes,
        ].map(csvCell).join(","),
      );
    }
  }
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="timesheets-${from}-to-${to}.csv"`,
    },
  });
}
