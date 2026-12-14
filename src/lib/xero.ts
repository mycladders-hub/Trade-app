import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { decrypt, encrypt } from "./secret";

/**
 * Xero OAuth 2.0 + Payroll AU. Create an app at https://developer.xero.com/app/manage
 * with redirect URI {APP_URL}/api/integrations/xero/callback.
 */
const AUTH_URL = "https://login.xero.com/identity/connect/authorize";
const TOKEN_URL = "https://identity.xero.com/connect/token";
const API = "https://api.xero.com";

export const XERO_SCOPES =
  process.env.XERO_SCOPES ??
  "openid profile email offline_access payroll.employees payroll.timesheets payroll.settings";

type Tokens = { access_token: string; refresh_token: string; expires_at: number };

export function xeroConfigured() {
  return !!(process.env.XERO_CLIENT_ID && process.env.XERO_CLIENT_SECRET);
}

function redirectUri() {
  return `${process.env.APP_URL ?? "http://localhost:3000"}/api/integrations/xero/callback`;
}

export function authorizeUrl(state: string) {
  const u = new URL(AUTH_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", process.env.XERO_CLIENT_ID!);
  u.searchParams.set("redirect_uri", redirectUri());
  u.searchParams.set("scope", XERO_SCOPES);
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const basic = Buffer.from(`${process.env.XERO_CLIENT_ID}:${process.env.XERO_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`Xero token request failed (${res.status}): ${await res.text()}`);
  const j = await res.json();
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in - 60) * 1000 };
}

export async function exchangeCode(orgId: string, code: string) {
  const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  const conns = await fetch(`${API}/connections`, { headers: { authorization: `Bearer ${tokens.access_token}` } }).then((r) => r.json());
  const tenant = Array.isArray(conns) ? conns.find((c) => c.tenantType === "ORGANISATION") ?? conns[0] : null;
  if (!tenant) throw new Error("No Xero organisation was connected.");
  const db = await getDb();
  await db
    .insert(schema.integrations)
    .values({ orgId, provider: "xero", secretEnc: encrypt(JSON.stringify(tokens)), tenantId: tenant.tenantId, tenantName: tenant.tenantName })
    .onConflictDoUpdate({
      target: [schema.integrations.orgId, schema.integrations.provider],
      set: { secretEnc: encrypt(JSON.stringify(tokens)), tenantId: tenant.tenantId, tenantName: tenant.tenantName, connectedAt: new Date() },
    });
}

async function connection(orgId: string) {
  const db = await getDb();
  const [row] = await db.select().from(schema.integrations).where(and(eq(schema.integrations.orgId, orgId), eq(schema.integrations.provider, "xero")));
  if (!row?.secretEnc || !row.tenantId) throw new Error("Xero isn't connected.");
  let tokens = JSON.parse(decrypt(row.secretEnc)) as Tokens;
  if (tokens.expires_at < Date.now()) {
    tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    await db.update(schema.integrations).set({ secretEnc: encrypt(JSON.stringify(tokens)) }).where(eq(schema.integrations.id, row.id));
  }
  return { row, tokens };
}

export async function xeroFetch(orgId: string, path: string, init: RequestInit = {}) {
  const { row, tokens } = await connection(orgId);
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${tokens.access_token}`,
      "xero-tenant-id": row.tenantId!,
      accept: "application/json",
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Xero ${path} failed (${res.status}): ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

export type XeroEmployee = { EmployeeID: string; FirstName: string; LastName: string; Email?: string; Status?: string };
export type XeroEarningsRate = { EarningsRateID: string; Name: string; EarningsType?: string; RateType?: string };

export async function listEmployees(orgId: string): Promise<XeroEmployee[]> {
  const j = await xeroFetch(orgId, "/payroll.xro/1.0/Employees");
  return (j?.Employees ?? []).filter((e: XeroEmployee) => e.Status !== "TERMINATED");
}

export async function listEarningsRates(orgId: string): Promise<XeroEarningsRate[]> {
  const j = await xeroFetch(orgId, "/payroll.xro/1.0/PayItems");
  return j?.PayItems?.EarningsRates ?? [];
}

/**
 * One draft timesheet per employee for the pay period. `hoursByDay` must have
 * one entry per day from start to end. The period must match the employee's
 * pay calendar in Xero or Xero rejects it.
 */
export async function pushTimesheets(
  orgId: string,
  start: string,
  end: string,
  sheets: { employeeId: string; earningsRateId: string; hoursByDay: number[] }[],
) {
  const body = {
    Timesheets: sheets.map((s) => ({
      EmployeeID: s.employeeId,
      StartDate: start,
      EndDate: end,
      Status: "DRAFT",
      TimesheetLines: [{ EarningsRateID: s.earningsRateId, NumberOfUnits: s.hoursByDay.map((h) => Math.round(h * 100) / 100) }],
    })),
  };
  return xeroFetch(orgId, "/payroll.xro/1.0/Timesheets", { method: "POST", body: JSON.stringify(body) });
}
