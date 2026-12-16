import { issueToken, KITCHEN_COOKIE, rateLimit } from "@/lib/apiGuard";
import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function matchesPin(input: string, expected: string) {
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "kitchen-auth", 10, 60_000);
  if (limited) return limited;

  const expected = process.env.KITCHEN_PIN?.trim();
  if (!expected) {
    return NextResponse.json({ ok: true, pinRequired: false });
  }

  const body = (await request.json().catch(() => ({}))) as { pin?: string };
  const provided = (body.pin || "").trim();
  if (!provided || !matchesPin(provided, expected)) {
    return NextResponse.json({ ok: false, pinRequired: true, error: "Invalid PIN." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true, pinRequired: false });
  res.cookies.set(KITCHEN_COOKIE, issueToken("kitchen"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 43200,
  });
  return res;
}
