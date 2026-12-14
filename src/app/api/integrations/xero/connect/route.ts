import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { getSession } from "@/lib/auth";
import { secretKeyBytes } from "@/lib/secret";
import { authorizeUrl, xeroConfigured } from "@/lib/xero";

export async function GET() {
  const s = await getSession();
  if (!s || (s.user.role !== "owner" && s.user.role !== "admin")) return new Response("Not allowed", { status: 403 });
  if (!xeroConfigured()) return new Response("Set XERO_CLIENT_ID and XERO_CLIENT_SECRET first.", { status: 500 });
  const state = await new SignJWT({ org: s.org.id, purpose: "xero" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.user.id)
    .setExpirationTime("10m")
    .sign(secretKeyBytes());
  return NextResponse.redirect(authorizeUrl(state));
}
