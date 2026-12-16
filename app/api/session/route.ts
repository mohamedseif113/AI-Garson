import { issueToken, KIOSK_COOKIE, rateLimit, verifyToken } from "@/lib/apiGuard";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function matchesSecret(input: string, expected: string) {
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "session", 20, 60_000);
  if (limited) return limited;

  const expected = process.env.KIOSK_DEVICE_SECRET?.trim();
  const store = await cookies();
  const existing = store.get(KIOSK_COOKIE)?.value;
  if (verifyToken(existing, "kiosk")) {
    return NextResponse.json({ ok: true, requiresSecret: false });
  }

  if (expected) {
    const body = (await request.json().catch(() => ({}))) as { secret?: string };
    const provided = (body.secret || request.headers.get("x-kiosk-secret") || "").trim();
    if (!provided || !matchesSecret(provided, expected)) {
      return NextResponse.json({ ok: false, requiresSecret: true, error: "Invalid device secret." }, { status: 401 });
    }
  }

  const res = NextResponse.json({ ok: true, requiresSecret: false });
  res.cookies.set(KIOSK_COOKIE, issueToken("kiosk"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 43200,
  });
  return res;
}
