import {
  ADMIN_COOKIE,
  adminConfigError,
  checkLoginRateLimit,
  issueAdminToken,
  resetLoginRateLimit,
  timingSafeMatch,
} from "@/lib/adminAuth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const cfgErr = adminConfigError();
  if (cfgErr) {
    return NextResponse.json({ ok: false, error: cfgErr }, { status: 503 });
  }

  const limited = checkLoginRateLimit(request);
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as { pin?: string };
  const provided = typeof body.pin === "string" ? body.pin.trim() : "";
  const expected = process.env.ADMIN_PIN!.trim();

  if (!provided || !timingSafeMatch(provided, expected)) {
    return NextResponse.json({ ok: false, error: "Hatalı PIN." }, { status: 401 });
  }

  resetLoginRateLimit(request);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, issueAdminToken(), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8 * 3600,
  });
  return res;
}
