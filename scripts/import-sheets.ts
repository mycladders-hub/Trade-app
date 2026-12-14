/**
 * Moves a business off the Google Sheets clock-on app.
 *
 * 1. In the old "Timesheet Log" sheet, File → Download → CSV for each tab:
 *    Crew, Jobs, Schedule, Log, Requests, SWMS, SWMS Sign-off
 *    and save them in one folder as Crew.csv, Jobs.csv, ... (tab name + .csv).
 * 2. Stop the dev server (the embedded database allows one process at a time).
 * 3. npm run import:sheets -- --dir ./sheets-export --org-name "MyCladders" --slug mycladders \
 *      --owner-name "Kenny" --owner-email you@example.com --owner-password 'a-long-password'
 *
 * Safe to run again: people are matched by name, jobs by number, and taps by
 * their original Log ID, so nothing is doubled.
 */
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../src/db";
import { localDate, zonedToUtc } from "../src/lib/time";

const args = Object.fromEntries(
  process.argv.slice(2).reduce<string[][]>((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const DIR = args.dir ?? "./sheets-export";
const TZ = args.timezone ?? "Australia/Brisbane";

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

function readTab(name: string) {
  const file = path.join(DIR, `${name}.csv`);
  if (!fs.existsSync(file)) {
    console.log(`  (no ${name}.csv, skipping)`);
    return [];
  }
  return parseCsv(fs.readFileSync(file, "utf8"));
}

/** "2026-11-14", "14/11/2026" or "11/14/2026 8:23:59" → ISO date (+ time). */
function parseWhen(s: string, usStyle: boolean): { date: string; time?: string } | null {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?/);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] };
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?/);
  if (!m) return null;
  const [a, b] = [m[1], m[2]].map((x) => x.padStart(2, "0"));
  const [month, day] = usStyle ? [a, b] : [b, a];
  return { date: `${m[3]}-${month}-${day}`, time: m[4] };
}

const EVENT: Record<string, string> = {
  "clock on": "clock_on", "clock off": "clock_off", "smoko start": "smoko_start",
  "smoko end": "smoko_end", "switch job": "switch", switch: "switch",
};
const FLAG = (s: string) => {
  const v = s.toLowerCase();
  if (!v) return null;
  if (v.includes("off")) return "off_site";
  if (v.includes("on")) return "on_site";
  if (v.includes("gps")) return "no_gps";
  return null;
};
const yes = (s: string) => /^(y|yes|true|1|done)$/i.test(s);

async function main() {
  for (const k of ["org-name", "slug", "owner-name", "owner-email", "owner-password"]) {
    if (!args[k]) throw new Error(`Missing --${k}`);
  }
  const db = await getDb();

  // Organisation + owner
  let [org] = await db.select().from(schema.organisations).where(eq(schema.organisations.slug, args.slug));
  if (!org) {
    [org] = await db.insert(schema.organisations).values({ name: args["org-name"], slug: args.slug, timezone: TZ, plan: "pro", subscriptionStatus: "active" }).returning();
    console.log(`Created organisation ${org.name} (/c/${org.slug})`);
  }
  const ownerEmail = args["owner-email"].toLowerCase();
  const [owner] = await db.select().from(schema.users).where(eq(schema.users.email, ownerEmail));
  if (!owner) {
    await db.insert(schema.users).values({
      orgId: org.id, name: args["owner-name"], email: ownerEmail, role: "owner",
      passwordHash: await bcrypt.hash(args["owner-password"], 12),
    });
    console.log(`Created owner login ${ownerEmail}`);
  }

  // Crew
  const people = new Map<string, string>(); // lower name → user id
  for (const u of await db.select().from(schema.users).where(eq(schema.users.orgId, org.id))) people.set(u.name.toLowerCase(), u.id);
  let n = 0;
  for (const r of readTab("Crew")) {
    if (!r.Name) continue;
    const key = r.Name.toLowerCase();
    const role = /admin|office|owner/i.test(r.Role ?? "") ? "admin" : /super|lead|foreman/i.test(r.Role ?? "") ? "supervisor" : "crew";
    const values = {
      name: r.Name,
      role: people.has(key) ? undefined : role,
      active: r.Active ? yes(r.Active) || /active/i.test(r.Active) : true,
      email: r.Email ? r.Email.toLowerCase() : undefined,
      ...(r.PIN && /^\d{4,8}$/.test(r.PIN) ? { pinHash: await bcrypt.hash(r.PIN, 10) } : {}),
    };
    if (people.has(key)) {
      const { role: _r, email: _e, ...rest } = values;
      await db.update(schema.users).set(rest).where(eq(schema.users.id, people.get(key)!));
    } else {
      // Emails are unique across the platform: skip one that's already used.
      const emailTaken = values.email ? (await db.select().from(schema.users).where(eq(schema.users.email, values.email))).length > 0 : false;
      const [u] = await db.insert(schema.users).values({ ...values, role, email: emailTaken ? null : values.email, orgId: org.id }).returning();
      people.set(key, u.id);
    }
    n++;
  }
  console.log(`Crew: ${n}`);

  // Jobs
  const jobsByNumber = new Map<string, string>();
  for (const j of await db.select().from(schema.jobs).where(eq(schema.jobs.orgId, org.id))) jobsByNumber.set(j.number, j.id);
  n = 0;
  const ensureJob = async (number: string, name?: string) => {
    if (!number) return null;
    if (jobsByNumber.has(number)) return jobsByNumber.get(number)!;
    const [j] = await db.insert(schema.jobs).values({ orgId: org.id, number, name: name || `Job ${number}`, source: "sheets" }).returning();
    jobsByNumber.set(number, j.id);
    return j.id;
  };
  for (const r of readTab("Jobs")) {
    const number = r["Job Number"];
    if (!number) continue;
    const lat = Number(r.Lat), lng = Number(r.Lng);
    const values = {
      name: r["Job Name"] || `Job ${number}`,
      address: r.Address || null,
      lat: r.Lat && Number.isFinite(lat) ? lat : null,
      lng: r.Lng && Number.isFinite(lng) ? lng : null,
      status: /complete|done|closed/i.test(r.Status ?? "") ? "complete" : /quote/i.test(r.Status ?? "") ? "quote" : "active",
      workType: r["Work Type"] || null,
    };
    if (jobsByNumber.has(number)) await db.update(schema.jobs).set(values).where(eq(schema.jobs.id, jobsByNumber.get(number)!));
    else {
      const [j] = await db.insert(schema.jobs).values({ ...values, number, orgId: org.id, source: "sheets" }).returning();
      jobsByNumber.set(number, j.id);
    }
    n++;
  }
  console.log(`Jobs: ${n}`);

  const personId = (name: string) => people.get((name ?? "").toLowerCase()) ?? null;

  // Schedule
  n = 0;
  for (const r of readTab("Schedule")) {
    const when = parseWhen(r.Date, false);
    const userId = personId(r.Name);
    const jobId = await ensureJob(r["Job Number"]);
    if (!when || !userId || !jobId) continue;
    const exists = await db.select({ id: schema.scheduleEntries.id }).from(schema.scheduleEntries)
      .where(and(eq(schema.scheduleEntries.userId, userId), eq(schema.scheduleEntries.date, when.date), eq(schema.scheduleEntries.jobId, jobId)));
    if (exists.length) continue;
    await db.insert(schema.scheduleEntries).values({ orgId: org.id, date: when.date, userId, jobId, startTime: r["Start Time"]?.slice(0, 5) || null, notes: r.Notes || null });
    n++;
  }
  console.log(`Schedule entries: ${n}`);

  // Log (clock taps). The sheet writes timestamps as M/D/YYYY H:MM:SS.
  n = 0;
  let skipped = 0;
  const seen = new Set(
    (await db.select({ c: schema.timeEvents.comment }).from(schema.timeEvents).where(eq(schema.timeEvents.orgId, org.id)))
      .map((x) => x.c?.match(/\[sheet:([^\]]+)\]/)?.[1]).filter(Boolean),
  );
  for (const r of readTab("Log")) {
    const type = EVENT[(r.Event ?? "").toLowerCase()];
    const userId = personId(r.Name);
    const when = parseWhen(r.Timestamp, true);
    if (!type || !userId || !when?.time) { skipped++; continue; }
    if (r.ID && seen.has(r.ID)) continue;
    const at = zonedToUtc(when.date, when.time, TZ);
    const num = (s: string) => (s && Number.isFinite(Number(s)) ? Number(s) : null);
    const loggedBy = r["Logged By"] && r["Logged By"] !== r.Name ? personId(r["Logged By"]) : userId;
    await db.insert(schema.timeEvents).values({
      orgId: org.id, userId, type, at,
      workDate: parseWhen(r.Date, false)?.date ?? localDate(at, TZ),
      jobId: await ensureJob(r["Job Number"], r.Job),
      lat: num(r.Lat), lng: num(r.Lng),
      accuracyM: num(r["Accuracy (m)"]) != null ? Math.round(num(r["Accuracy (m)"])!) : null,
      distanceM: num(r["Distance (m)"]) != null ? Math.round(num(r["Distance (m)"])!) : null,
      locationFlag: FLAG(r["Location Flag"] ?? ""),
      reason: r.Reason || null,
      // Old photos stay in Google Drive; keep the link where the office can see it.
      comment: [r.Comment, r["Photo Link"] ? `Photo: ${r["Photo Link"]}` : "", r.ID ? `[sheet:${r.ID}]` : ""].filter(Boolean).join(" ") || null,
      lateMinutes: num(r["Late (min)"]),
      blowOff: r["Blow-off"] ? yes(r["Blow-off"]) : null,
      cleanUp: r["Clean-up"] ? yes(r["Clean-up"]) : null,
      loggedById: loggedBy,
      enteredLater: yes(r["Entered Later"] ?? ""),
    });
    n++;
  }
  console.log(`Clock taps: ${n} imported, ${skipped} skipped (unknown person or event)`);

  // Requests
  n = 0;
  const TYPE = (s: string) => (/sick/i.test(s) ? "sick" : /annual|leave|holiday/i.test(s) ? "annual_leave" : /early/i.test(s) ? "early_finish" : /late/i.test(s) ? "late_start" : "other");
  for (const r of readTab("Requests")) {
    const userId = personId(r.Name);
    const when = parseWhen(r.Date, false);
    if (!userId || !when) continue;
    await db.insert(schema.leaveRequests).values({
      orgId: org.id, userId, type: TYPE(r.Type ?? ""), date: when.date,
      endDate: parseWhen(r["End Date"], false)?.date ?? null, time: r.Time || null, reason: r.Reason || null,
      status: /approv/i.test(r.Status ?? "") ? "approved" : /declin|reject/i.test(r.Status ?? "") ? "declined" : "pending",
      decidedById: personId(r["Decided By"]),
    });
    n++;
  }
  console.log(`Requests: ${n}`);

  // SWMS (links to the existing Google Docs)
  n = 0;
  for (const r of readTab("SWMS")) {
    if (!r.Title) continue;
    const dup = await db.select({ id: schema.swms.id }).from(schema.swms)
      .where(and(eq(schema.swms.orgId, org.id), eq(schema.swms.title, r.Title), eq(schema.swms.version, Number(r.Version) || 1)));
    if (dup.length) continue;
    const forAll = !r["Job Number"] || r["Job Number"].toUpperCase() === "ALL";
    await db.insert(schema.swms).values({
      orgId: org.id,
      title: r.Title,
      version: Number(r.Version) || 1,
      content: r.Details || null,
      link: r.Link || null,
      jobId: forAll ? null : await ensureJob(r["Job Number"]),
      workType: forAll && r["Work Type"] && !/generic/i.test(r.Type ?? "") ? r["Work Type"] : null,
    });
    n++;
  }
  console.log(`SWMS: ${n} (crew will sign each once in the new app)`);
  console.log(`\nDone. Crew log in at /c/${org.slug}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
