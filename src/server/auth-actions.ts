"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { startSession, endSession, OFFICE_ROLES, type Role } from "@/lib/auth";

export type FormState = { error?: string; ok?: string } | undefined;

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

const SignupSchema = z.object({
  business: z.string().trim().min(2, "Business name is too short"),
  name: z.string().trim().min(2, "Your name is too short"),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(10, "Password needs at least 10 characters"),
});

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const parsed = SignupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { business, name, email, password } = parsed.data;
  const db = await getDb();

  const existing = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (existing.length) return { error: "That email already has an account. Log in instead." };

  let slug = slugify(business) || "team";
  const taken = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.organisations)
    .where(sql`${schema.organisations.slug} = ${slug} or ${schema.organisations.slug} like ${slug + "-%"}`);
  if (taken[0].n > 0) slug = `${slug}-${taken[0].n + 1}`;

  const user = await db.transaction(async (tx) => {
    const [org] = await tx
      .insert(schema.organisations)
      .values({ name: business, slug, trialEndsAt: new Date(Date.now() + 14 * 86400000) })
      .returning();
    const [u] = await tx
      .insert(schema.users)
      .values({
        orgId: org.id,
        name,
        email,
        role: "owner",
        passwordHash: await bcrypt.hash(password, 12),
      })
      .returning();
    return u;
  });

  await startSession(user);
  redirect("/app?welcome=1");
}

export async function officeLogin(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const db = await getDb();
  const [u] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.email, email), eq(schema.users.active, true)));
  if (!u?.passwordHash || !(await bcrypt.compare(password, u.passwordHash))) {
    return { error: "Email or password is wrong." };
  }
  await startSession(u);
  redirect(OFFICE_ROLES.includes(u.role as Role) ? "/app" : "/crew");
}

// Simple in-memory throttle for PIN guesses. Use a shared store (Redis) when
// running more than one server instance.
const pinFails = new Map<string, { n: number; until: number }>();

export async function crewLogin(_: FormState, form: FormData): Promise<FormState> {
  const slug = String(form.get("slug") ?? "");
  const userId = String(form.get("userId") ?? "");
  const pin = String(form.get("pin") ?? "");
  const key = `${slug}:${userId}`;
  const f = pinFails.get(key);
  if (f && f.until > Date.now()) return { error: "Too many wrong PINs. Wait a few minutes." };

  const db = await getDb();
  const [row] = await db
    .select({ user: schema.users })
    .from(schema.users)
    .innerJoin(schema.organisations, eq(schema.users.orgId, schema.organisations.id))
    .where(and(eq(schema.organisations.slug, slug), eq(schema.users.id, userId), eq(schema.users.active, true)));

  if (!row?.user.pinHash || !(await bcrypt.compare(pin, row.user.pinHash))) {
    const n = (f?.n ?? 0) + 1;
    pinFails.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
    return { error: "Wrong PIN." };
  }
  pinFails.delete(key);
  await startSession(row.user, 90);
  redirect("/crew");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
