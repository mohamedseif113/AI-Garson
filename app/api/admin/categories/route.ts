import { cleanText, isValidSlug, logMenuAudit, requireAdmin, supabaseConfig } from "@/lib/adminAuth";
import { clearMenuCache } from "@/lib/menuServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });

  const id = cleanText(body.id, 80);
  const nameTr = cleanText(body.name_tr, 100);
  const nameEn = cleanText(body.name_en, 100) || nameTr;
  const sortOrder = Math.max(0, Math.min(999, Math.floor(Number(body.sort_order) || 99)));
  if (!isValidSlug(id) || !nameTr) {
    return NextResponse.json({ error: "Geçerli kategori ID ve Türkçe ad gerekli." }, { status: 400 });
  }

  const res = await fetch(`${sb.url}/rest/v1/menu_categories`, {
    method: "POST",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      id,
      name_tr: nameTr,
      name_en: nameEn,
      sort_order: sortOrder,
      visible: body.visible === undefined ? true : Boolean(body.visible),
    }),
  });

  if (!res.ok) {
    return NextResponse.json({ error: "Kategori eklenemedi." }, { status: 400 });
  }

  clearMenuCache();
  await logMenuAudit(sb, `Yeni kategori: ${nameTr}`);
  const rows = await res.json();
  return NextResponse.json({ ok: true, category: Array.isArray(rows) ? rows[0] : rows });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });

  const id = cleanText(body.id, 80);
  if (!isValidSlug(id)) return NextResponse.json({ error: "Geçersiz kategori ID." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (body.name_tr !== undefined) {
    const v = cleanText(body.name_tr, 100);
    if (!v) return NextResponse.json({ error: "Kategori adı boş olamaz." }, { status: 400 });
    patch.name_tr = v;
  }
  if (body.name_en !== undefined) patch.name_en = cleanText(body.name_en, 100);
  if (body.visible !== undefined) patch.visible = Boolean(body.visible);
  if (body.sort_order !== undefined) patch.sort_order = Math.max(0, Math.min(999, Math.floor(Number(body.sort_order) || 0)));

  const res = await fetch(`${sb.url}/rest/v1/menu_categories?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) return NextResponse.json({ error: "Kategori güncellenemedi." }, { status: 400 });

  clearMenuCache();
  await logMenuAudit(sb, `Kategori güncellendi: ${typeof patch.name_tr === "string" ? patch.name_tr : id}`);
  const rows = await res.json();
  return NextResponse.json({ ok: true, category: Array.isArray(rows) ? rows[0] : rows });
}
