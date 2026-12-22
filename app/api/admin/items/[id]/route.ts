import {
  cleanText,
  deleteStorageObject,
  isValidSlug,
  logMenuAudit,
  requireAdmin,
  supabaseConfig,
  validatePrice,
} from "@/lib/adminAuth";
import { clearOtherTodaysSpecial, validateAliases, validateChoices } from "@/lib/adminMenuValidate";
import { clearMenuCache } from "@/lib/menuServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const { id } = await context.params;
  if (!isValidSlug(id)) return NextResponse.json({ error: "Geçersiz ürün ID." }, { status: 400 });

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.category_id !== undefined) {
    const cat = cleanText(body.category_id, 80);
    if (!isValidSlug(cat)) return NextResponse.json({ error: "Geçersiz kategori." }, { status: 400 });
    patch.category_id = cat;
  }
  if (body.name_tr !== undefined) {
    const v = cleanText(body.name_tr, 120);
    if (!v) return NextResponse.json({ error: "Türkçe ad boş olamaz." }, { status: 400 });
    patch.name_tr = v;
  }
  if (body.name_en !== undefined) patch.name_en = cleanText(body.name_en, 120);
  if (body.description_tr !== undefined) patch.description_tr = cleanText(body.description_tr, 500);
  if (body.description_en !== undefined) patch.description_en = cleanText(body.description_en, 500);
  if (body.price !== undefined) {
    const p = validatePrice(body.price);
    if (p === null) return NextResponse.json({ error: "Fiyat 0 ile 100000 arasında olmalı." }, { status: 400 });
    patch.price = p;
  }
  if (body.portion !== undefined) patch.portion = cleanText(body.portion, 80) || "1 porsiyon";
  if (body.image !== undefined) patch.image = cleanText(body.image, 500);
  if (body.image_position !== undefined) patch.image_position = cleanText(body.image_position, 40);
  if (body.featured !== undefined) patch.featured = Boolean(body.featured);
  if (body.available !== undefined) patch.available = Boolean(body.available);
  if (body.todays_special !== undefined) {
    const flag = Boolean(body.todays_special);
    if (flag) await clearOtherTodaysSpecial(sb, id);
    patch.todays_special = flag;
  }
  if (body.pairing_id !== undefined) {
    const p = cleanText(body.pairing_id, 80);
    if (p && !isValidSlug(p)) return NextResponse.json({ error: "Geçersiz eşleştirme." }, { status: 400 });
    patch.pairing_id = p || null;
  }
  if (body.sort_order !== undefined) {
    patch.sort_order = Math.max(0, Math.min(9999, Math.floor(Number(body.sort_order) || 0)));
  }
  if (body.aliases !== undefined) {
    const a = validateAliases(body.aliases);
    if (!a) return NextResponse.json({ error: "Anahtar kelimeler geçersiz." }, { status: 400 });
    patch.aliases = a;
  }
  if (body.sizes !== undefined) {
    const s = validateChoices(body.sizes, "sizes");
    if (!s) return NextResponse.json({ error: "Seçenekler/boyutlar geçersiz." }, { status: 400 });
    patch.sizes = s;
  }
  if (body.extras !== undefined) {
    const e = validateChoices(body.extras, "extras");
    if (!e) return NextResponse.json({ error: "Ekstralar geçersiz." }, { status: 400 });
    patch.extras = e;
  }

  // Delete old storage file if image is explicitly cleared or replaced
  if (patch.image !== undefined) {
    const prevRes = await fetch(`${sb.url}/rest/v1/menu_items?id=eq.${encodeURIComponent(id)}&select=image`, {
      headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
      cache: "no-store",
    });
    if (prevRes.ok) {
      const prevRows = (await prevRes.json()) as { image?: string }[];
      const oldImg = prevRows[0]?.image;
      if (oldImg && oldImg !== patch.image) {
        await deleteStorageObject(sb, oldImg);
      }
    }
  }

  const res = await fetch(`${sb.url}/rest/v1/menu_items?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) {
    const err = await res.text();
    return NextResponse.json({ error: `Güncelleme hatası: ${err.slice(0, 200)}` }, { status: 400 });
  }

  clearMenuCache();
  const label = typeof patch.name_tr === "string" ? patch.name_tr : id;
  const note =
    Object.keys(patch).length === 2 && patch.available !== undefined
      ? `${label}: ${patch.available ? "Satışta" : "Tükendi"}`
      : `Güncellendi: ${label}`;
  await logMenuAudit(sb, note);

  const updated = await res.json();
  return NextResponse.json({ ok: true, item: Array.isArray(updated) ? updated[0] : updated });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const { id } = await context.params;
  if (!isValidSlug(id)) return NextResponse.json({ error: "Geçersiz ürün ID." }, { status: 400 });

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const prevRes = await fetch(`${sb.url}/rest/v1/menu_items?id=eq.${encodeURIComponent(id)}&select=image,name_tr`, {
    headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
    cache: "no-store",
  });
  const prevRows = prevRes.ok ? ((await prevRes.json()) as { image?: string; name_tr?: string }[]) : [];

  const res = await fetch(`${sb.url}/rest/v1/menu_items?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
  });

  if (!res.ok) {
    return NextResponse.json({ error: "Ürün silinemedi." }, { status: 400 });
  }

  if (prevRows[0]?.image) {
    await deleteStorageObject(sb, prevRows[0].image);
  }
  clearMenuCache();
  await logMenuAudit(sb, `Silindi: ${prevRows[0]?.name_tr || id}`);
  return NextResponse.json({ ok: true });
}
