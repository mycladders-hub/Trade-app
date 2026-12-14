import { notFound } from "next/navigation";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import CrewPinLogin from "./pin-login";

export default async function CrewLoginPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = await getDb();
  const [org] = await db.select().from(schema.organisations).where(eq(schema.organisations.slug, slug));
  if (!org) notFound();
  const crew = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.users)
    .where(and(eq(schema.users.orgId, org.id), eq(schema.users.active, true), isNotNull(schema.users.pinHash)))
    .orderBy(asc(schema.users.name));

  return (
    <main className="phone">
      <header><strong>{org.name}</strong></header>
      <CrewPinLogin slug={slug} crew={crew} />
    </main>
  );
}
