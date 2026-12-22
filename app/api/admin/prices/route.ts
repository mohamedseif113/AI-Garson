import { isValidSlug, logMenuAudit, requireAdmin, supabaseConfig, validatePrice } from "@/lib/adminAuth";
import { clearMenuCache } from "@/lib/menuServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { updates?: { id?: string; price?: unknown }[] } | null;
  if (!body || !Array.isArray(body.updates) || body.updates.length === 0 || body.updates.length > 200) {
    return NextResponse.json({ error: "Geçersiz fiyat listesi." }, { status: 400 });
  }

  const valid: { id: string; price: number }[] = [];
  for (const row of body.updates) {
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const price = validatePrice(row.price);
    if (!isValidSlug(id) || price === null) {
      return NextResponse.json({ error: `Geçersiz değer (${id || "?"}).` }, { status: 400 });
    }
    valid.push({ id, price });
  }

  const now = new Date().toISOString();
  const headers = {
    apikey: sb.key,
    Authorization: `Bearer ${sb.key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  for (const item of valid) {
    const res = await fetch(`${sb.url}/rest/v1/menu_items?id=eq.${encodeURIComponent(item.id)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ price: item.price, updated_at: now }),
    });
    if (!res.ok) {
      return NextResponse.json({ error: `${item.id} güncellenemedi.` }, { status: 502 });
    }
  }

  clearMenuCache();
  await logMenuAudit(sb, `Toplu fiyat güncellemesi (${valid.length} ürün)`);
  return NextResponse.json({ ok: true, count: valid.length });
}
