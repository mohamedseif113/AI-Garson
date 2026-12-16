import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const KIOSK_COOKIE = "ai_garson_kiosk";
export const KITCHEN_COOKIE = "ai_garson_kitchen";

const RUNTIME_SECRET = crypto.randomBytes(32).toString("hex");
const buckets = new Map<string, { count: number; resetAt: number }>();

function signingKey() {
  return (
    process.env.SESSION_SECRET ||
    process.env.KIOSK_DEVICE_SECRET ||
    process.env.KITCHEN_PIN ||
    process.env.OPENAI_API_KEY ||
    RUNTIME_SECRET
  );
}

function sign(payload: string) {
  return crypto.createHmac("sha256", signingKey()).update(payload).digest("hex");
}

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function issueToken(scope: "kiosk" | "kitchen", ttlSeconds = 43200) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${scope}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token: string | undefined, scope: "kiosk" | "kitchen") {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [s, expStr, sig] = parts;
  if (s !== scope) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  return safeEqual(sig, sign(`${s}.${expStr}`));
}

export function clientIp(request: Request) {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "local";
}

export function rateLimit(request: Request, bucket: string, max = 30, windowMs = 60_000): NextResponse | null {
  const key = `${bucket}:${clientIp(request)}`;
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (entry.count >= max) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }
  entry.count += 1;
  return null;
}

export async function requireKiosk(request: Request): Promise<NextResponse | null> {
  const secret = process.env.KIOSK_DEVICE_SECRET?.trim();
  const headerSecret = request.headers.get("x-kiosk-secret")?.trim();
  if (secret && headerSecret && safeEqual(headerSecret, secret)) return null;

  const store = await cookies();
  const token = store.get(KIOSK_COOKIE)?.value;
  if (verifyToken(token, "kiosk")) return null;

  if (!secret) return null;

  return NextResponse.json(
    { error: "Kiosk session required.", requiresSecret: true },
    { status: 401 },
  );
}

export async function requireKitchen(request: Request): Promise<NextResponse | null> {
  const pin = process.env.KITCHEN_PIN?.trim();
  if (!pin) return null;

  const headerPin = request.headers.get("x-kitchen-pin")?.trim();
  if (headerPin && safeEqual(headerPin, pin)) return null;

  const store = await cookies();
  const token = store.get(KITCHEN_COOKIE)?.value;
  if (verifyToken(token, "kitchen")) return null;

  return NextResponse.json(
    { error: "Kitchen PIN required.", pinRequired: true },
    { status: 401 },
  );
}
