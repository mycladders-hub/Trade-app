import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getSession } from "@/lib/auth";
import { secretKeyBytes } from "@/lib/secret";
import { exchangeCode } from "@/lib/xero";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (msg: string) => NextResponse.redirect(new URL(`/app/settings?xero=${encodeURIComponent(msg)}#xero`, req.url));
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/login", req.url));
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return back(url.searchParams.get("error") ?? "Xero connection was cancelled.");
  try {
    const { payload } = await jwtVerify(state, secretKeyBytes());
    if (payload.purpose !== "xero" || payload.org !== s.org.id || payload.sub !== s.user.id) return back("Connection didn't match this login. Try again.");
    await exchangeCode(s.org.id, code);
    return back("connected");
  } catch (e) {
    return back((e as Error).message.slice(0, 200));
  }
}
