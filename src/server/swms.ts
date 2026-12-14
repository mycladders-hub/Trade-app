import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";

/**
 * The SWMS that applies to a job: the job's own, else the default for its
 * work type, else the business-wide default.
 */
export async function swmsForJob(orgId: string, jobId: string) {
  const db = await getDb();
  const [job] = await db
    .select()
    .from(schema.jobs)
    .where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.orgId, orgId)));
  if (!job) return null;

  const pick = async (where: ReturnType<typeof and>) =>
    (await db.select().from(schema.swms).where(where).orderBy(desc(schema.swms.version), desc(schema.swms.createdAt)).limit(1))[0];

  return (
    (await pick(and(eq(schema.swms.orgId, orgId), eq(schema.swms.jobId, jobId)))) ??
    (job.workType
      ? await pick(and(eq(schema.swms.orgId, orgId), isNull(schema.swms.jobId), eq(schema.swms.workType, job.workType)))
      : undefined) ??
    (await pick(and(eq(schema.swms.orgId, orgId), isNull(schema.swms.jobId), isNull(schema.swms.workType)))) ??
    null
  );
}

/** The SWMS this person still has to sign before working on this job, if any. */
export async function unsignedSwms(orgId: string, userId: string, jobId: string) {
  const s = await swmsForJob(orgId, jobId);
  if (!s) return null;
  const db = await getDb();
  const signed = await db
    .select({ id: schema.swmsSignoffs.id })
    .from(schema.swmsSignoffs)
    .where(
      and(
        eq(schema.swmsSignoffs.swmsId, s.id),
        eq(schema.swmsSignoffs.swmsVersion, s.version),
        eq(schema.swmsSignoffs.userId, userId),
        eq(schema.swmsSignoffs.jobId, jobId),
      ),
    )
    .limit(1);
  return signed.length ? null : s;
}
