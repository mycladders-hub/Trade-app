import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { secretKeyBytes } from "./secret";
import type { Organisation, User } from "@/db/schema";

const COOKIE = "tb_session";

export type Role = "owner" | "admin" | "supervisor" | "crew";
export const OFFICE_ROLES: Role[] = ["owner", "admin", "supervisor"];

export async function startSession(user: { id: string; orgId: string }, days = 30) {
  const token = await new SignJWT({ org: user.orgId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
    .sign(secretKeyBytes());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: days * 86400,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export type Session = { user: User; org: Organisation };

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKeyBytes());
    const db = await getDb();
    const rows = await db
      .select({ user: schema.users, org: schema.organisations })
      .from(schema.users)
      .innerJoin(schema.organisations, eq(schema.users.orgId, schema.organisations.id))
      .where(
        and(
          eq(schema.users.id, String(payload.sub)),
          eq(schema.users.orgId, String(payload.org)),
          eq(schema.users.active, true),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/** For office pages: owner, admin or supervisor. */
export async function requireOffice(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!OFFICE_ROLES.includes(s.user.role as Role)) redirect("/crew");
  return s;
}

/** For owner/admin-only actions (settings, billing, integrations). */
export async function requireAdmin(): Promise<Session> {
  const s = await requireOffice();
  if (s.user.role !== "owner" && s.user.role !== "admin") redirect("/app");
  return s;
}

/** For the crew app. Office staff can clock on too. */
export async function requireCrew(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}
