import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clientIp } from "./apiGuard";

export const ADMIN_COOKIE = "ai_garson_admin";
const ADMIN_TTL_SECONDS = 8 * 3600;
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");
const loginBuckets = new Map<string, { count: number; resetAt: number }>();

export function adminConfigError(): string | null {
  const pin = process.env.ADMIN_PIN?.trim();
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (process.env.NODE_ENV === "production") {
    if (!pin || !secret) {
      return "Admin panel disabled: ADMIN_PIN and ADMIN_SESSION_SECRET must be set in production.";
    }
  } else if (!pin) {
    return "ADMIN_PIN is not configured in .env.local.";
  }
  return null;
}

function getSecret(): string {
  return process.env.ADMIN_SESSION_SECRET?.trim() || DEV_FALLBACK_SECRET;
}

export function timingSafeMatch(input: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function checkLoginRateLimit(request: Request): NextResponse | null {
  const key = `admin-login:${clientIp(request)}`;
  const now = Date.now();
  const windowMs = 10 * 60_000;
  const max = 5;
  const entry = loginBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    loginBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (entry.count >= max) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return NextResponse.json(
      { error: "Çok fazla deneme. Lütfen 10 dakika sonra tekrar deneyin." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }
  entry.count += 1;
  return null;
}

export function resetLoginRateLimit(request: Request) {
  loginBuckets.delete(`admin-login:${clientIp(request)}`);
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
}

export function issueAdminToken(): string {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_TTL_SECONDS;
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload = `admin.${exp}.${nonce}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 4) return false;
  const [scope, expStr, nonce, sig] = parts;
  if (scope !== "admin" || !nonce) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = sign(`${scope}.${expStr}.${nonce}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function isAdminAuthenticated(): Promise<{ ok: boolean; error?: string; status?: number }> {
  const cfgErr = adminConfigError();
  if (cfgErr && process.env.NODE_ENV === "production") {
    return { ok: false, error: cfgErr, status: 503 };
  }
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (!verifyAdminToken(token)) {
    return { ok: false, error: "Oturum gerekli.", status: 401 };
  }
  return { ok: true };
}

export async function requireAdmin(): Promise<NextResponse | null> {
  const check = await isAdminAuthenticated();
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status ?? 401 });
  }
  return null;
}

export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export function isValidSlug(id: string): boolean {
  return typeof id === "string" && id.length >= 1 && id.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

export function validatePrice(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return null;
  return Math.round(n * 100) / 100;
}

export function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

export function storagePathFromPublicUrl(url: string, supabaseUrl: string): string | null {
  const prefix = `${supabaseUrl}/storage/v1/object/public/menu/`;
  if (!url.startsWith(prefix)) return null;
  const rel = url.slice(prefix.length).split("?")[0];
  return rel ? decodeURIComponent(rel) : null;
}

export async function deleteStorageObject(sb: { url: string; key: string }, publicUrl: string | null | undefined) {
  if (!publicUrl) return;
  const objectPath = storagePathFromPublicUrl(publicUrl, sb.url);
  if (!objectPath) return;
  await fetch(`${sb.url}/storage/v1/object/menu/${objectPath}`, {
    method: "DELETE",
    headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
  }).catch(() => undefined);
}

export async function logMenuAudit(sb: { url: string; key: string }, summary: string) {
  await fetch(`${sb.url}/rest/v1/menu_audit`, {
    method: "POST",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ summary: summary.slice(0, 300) }),
  }).catch(() => undefined);
}
