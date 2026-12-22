import {
  cleanText,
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

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });

  const id = cleanText(body.id, 80);
  const categoryId = cleanText(body.category_id, 80);
  const nameTr = cleanText(body.name_tr, 120);
  const nameEn = cleanText(body.name_en, 120) || nameTr;
  const descTr = cleanText(body.description_tr, 500);
  const descEn = cleanText(body.description_en, 500) || descTr;
  const price = validatePrice(body.price);
  const portion = cleanText(body.portion, 80) || "1 porsiyon";
  const image = cleanText(body.image, 500);
  const imagePosition = cleanText(body.image_position, 40);
  const pairingId = cleanText(body.pairing_id, 80) || null;
  const sortOrder = Math.max(0, Math.min(9999, Math.floor(Number(body.sort_order) || 0)));
  const aliases = validateAliases(body.aliases);
  const sizes = validateChoices(body.sizes, "sizes");
  const extras = validateChoices(body.extras, "extras");

  if (!isValidSlug(id)) return NextResponse.json({ error: "Geçersiz ürün ID (slug olmalı)." }, { status: 400 });
  if (!isValidSlug(categoryId)) return NextResponse.json({ error: "Geçersiz kategori." }, { status: 400 });
  if (!nameTr) return NextResponse.json({ error: "Türkçe ürün adı zorunlu." }, { status: 400 });
  if (price === null) return NextResponse.json({ error: "Fiyat 0 ile 100000 arasında olmalı." }, { status: 400 });
  if (pairingId && !isValidSlug(pairingId)) return NextResponse.json({ error: "Geçersiz eşleştirme ürünü." }, { status: 400 });
  if (!aliases || !sizes || !extras) return NextResponse.json({ error: "Seçenekler veya anahtar kelimeler geçersiz." }, { status: 400 });

  const todaysSpecial = Boolean(body.todays_special);
  if (todaysSpecial) {
    await clearOtherTodaysSpecial(sb);
  }

  const row = {
    id,
    category_id: categoryId,
    name_tr: nameTr,
    name_en: nameEn,
    description_tr: descTr,
    description_en: descEn,
    price,
    portion,
    image,
    image_position: imagePosition,
    featured: Boolean(body.featured),
    available: body.available === undefined ? true : Boolean(body.available),
    todays_special: todaysSpecial,
    pairing_id: pairingId,
    aliases,
    sizes,
    extras,
    sort_order: sortOrder,
    updated_at: new Date().toISOString(),
  };

  const res = await fetch(`${sb.url}/rest/v1/menu_items`, {
    method: "POST",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(row),
  });

  if (!res.ok) {
    const err = await res.text();
    return NextResponse.json({ error: `Kayıt hatası: ${err.slice(0, 200)}` }, { status: 400 });
  }

  clearMenuCache();
  await logMenuAudit(sb, `Yeni ürün eklendi: ${nameTr} (${price} ₺)`);
  const created = await res.json();
  return NextResponse.json({ ok: true, item: Array.isArray(created) ? created[0] : created });
}
