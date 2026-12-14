/**
 * Demo business for trying the app: npm run db:seed
 * Office login: demo@example.com / demo-password-123
 * Crew login:   /c/demo  (every PIN is 1234)
 */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/db";
import { localDate } from "../src/lib/time";

async function main() {
  const db = await getDb();
  const [exists] = await db.select().from(schema.organisations).where(eq(schema.organisations.slug, "demo"));
  if (exists) {
    console.log("Demo business already exists.");
    process.exit(0);
  }
  const [org] = await db.insert(schema.organisations).values({
    name: "Demo Roofing", slug: "demo", trialEndsAt: new Date(Date.now() + 14 * 86400000),
  }).returning();
  const pin = await bcrypt.hash("1234", 10);
  await db.insert(schema.users).values({
    orgId: org.id, name: "Demo Owner", email: "demo@example.com", role: "owner",
    passwordHash: await bcrypt.hash("demo-password-123", 12), pinHash: pin,
  });
  const crew = await db.insert(schema.users).values(
    ["Sam Carter", "Alex Nguyen", "Jordan Smith"].map((name) => ({ orgId: org.id, name, role: "crew", pinHash: pin })),
  ).returning();
  const jobs = await db.insert(schema.jobs).values([
    { orgId: org.id, number: "1001", name: "Taylor re-roof", address: "12 Example St, Springfield QLD", lat: -27.6766, lng: 152.9036, workType: "Re-roof" },
    { orgId: org.id, number: "1002", name: "Box gutter replacement", address: "4 Sample Rd, Tingalpa QLD", lat: -27.4708, lng: 153.1298, workType: "Box gutter" },
  ]).returning();
  await db.insert(schema.swms).values({
    orgId: org.id, title: "SWMS – General roofing (demo)", content: "Demo SWMS. Replace with your own.\n\n- Edge protection installed before work starts\n- Harness and anchor points where edge protection isn't possible\n- Check for power lines\n- Barricade drop zones",
  });
  const today = localDate(new Date(), org.timezone);
  await db.insert(schema.scheduleEntries).values(
    crew.map((c, i) => ({ orgId: org.id, date: today, userId: c.id, jobId: jobs[i % 2].id, startTime: "06:30" })),
  );
  console.log("Demo business created. Office: demo@example.com / demo-password-123 · Crew: /c/demo PIN 1234");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
