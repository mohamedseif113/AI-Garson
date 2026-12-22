import {
  cleanText,
  deleteStorageObject,
  isValidSlug,
  requireAdmin,
  supabaseConfig,
} from "@/lib/adminAuth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Geçersiz form verisi." }, { status: 400 });

  const file = form.get("file");
  const itemId = cleanText(form.get("itemId"), 80);
  const oldUrl = cleanText(form.get("oldUrl"), 500);

  if (!isValidSlug(itemId)) {
    return NextResponse.json({ error: "Geçerli ürün ID gerekli." }, { status: 400 });
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Dosya seçilmedi." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json({ error: "Sadece JPG, PNG veya WEBP yüklenebilir." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Dosya boyutu en fazla 5 MB olabilir." }, { status: 400 });
  }

  const objectPath = `items/${itemId}-${Date.now()}.jpg`;
  const bytes = await file.arrayBuffer();

  const uploadRes = await fetch(`${sb.url}/storage/v1/object/menu/${objectPath}`, {
    method: "POST",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": file.type,
      "x-upsert": "true",
    },
    body: bytes,
  });

  if (!uploadRes.ok) {
    const err = await uploadRes.text();
    return NextResponse.json({ error: `Yükleme hatası: ${err.slice(0, 200)}` }, { status: 502 });
  }

  if (oldUrl) {
    await deleteStorageObject(sb, oldUrl);
  }

  const publicUrl = `${sb.url}/storage/v1/object/public/menu/${objectPath}`;
  return NextResponse.json({ ok: true, url: publicUrl });
}
