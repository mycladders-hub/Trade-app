"use server";

import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireOffice } from "@/lib/auth";
import { aiClientFor, aiErrorMessage, ask, SWMS_SYSTEM } from "@/lib/ai";
import { localDate } from "@/lib/time";

export async function draftSwms(input: { jobId?: string; workType?: string; notes?: string }): Promise<{ text?: string; error?: string }> {
  const { org } = await requireOffice();
  const client = aiClientFor(org);
  if (!client) return { error: "Add your Anthropic API key in Settings to use AI drafting." };

  let job: typeof schema.jobs.$inferSelect | undefined;
  if (input.jobId) {
    const db = await getDb();
    [job] = await db.select().from(schema.jobs).where(and(eq(schema.jobs.id, input.jobId), eq(schema.jobs.orgId, org.id)));
  }
  const notes = (input.notes ?? "").slice(0, 4000);
  const prompt = [
    `Business: ${org.name}`,
    `Date prepared: ${localDate(new Date(), org.timezone)}`,
    job ? `Job: ${job.number} — ${job.name}\nAddress: ${job.address ?? "not given"}\nWork type: ${job.workType ?? input.workType ?? "not given"}` : `Generic SWMS for work type: ${input.workType || "roofing"}`,
    notes ? `Job notes from the office:\n${notes}` : "No extra job notes.",
    "Write the SWMS.",
  ].join("\n\n");

  try {
    return { text: await ask(client, SWMS_SYSTEM, prompt) };
  } catch (e) {
    return { error: aiErrorMessage(e) };
  }
}
