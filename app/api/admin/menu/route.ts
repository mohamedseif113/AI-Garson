import { requireAdmin, supabaseConfig } from "@/lib/adminAuth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (auth) return auth;

  const sb = supabaseConfig();
  if (!sb) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  const headers = { apikey: sb.key, Authorization: `Bearer ${sb.key}` };
  const [catRes, itemRes, auditRes] = await Promise.all([
    fetch(`${sb.url}/rest/v1/menu_categories?select=*&order=sort_order.asc`, { headers, cache: "no-store" }),
    fetch(`${sb.url}/rest/v1/menu_items?select=*&order=sort_order.asc`, { headers, cache: "no-store" }),
    fetch(`${sb.url}/rest/v1/menu_audit?select=*&order=created_at.desc&limit=25`, { headers, cache: "no-store" }).catch(
      () => null,
    ),
  ]);

  if (!catRes.ok || !itemRes.ok) {
    return NextResponse.json({ error: "Failed to load menu from Supabase." }, { status: 502 });
  }

  const categories = await catRes.json();
  const items = await itemRes.json();
  const audit = auditRes && auditRes.ok ? await auditRes.json() : [];

  return NextResponse.json({ categories, items, audit });
}
