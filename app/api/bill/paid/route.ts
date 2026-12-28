import { rateLimit, requireKitchen } from "@/lib/apiGuard";
import { getSupabaseAdmin, sbHeaders } from "@/lib/ordersServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const limited = rateLimit(request, "bill-paid", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKitchen(request);
  if (auth) return auth;

  const body = (await request.json().catch(() => null)) as { table?: unknown; orderIds?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  let query = "";
  if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
    const cleanIds = body.orderIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    if (cleanIds.length === 0) {
      return NextResponse.json({ error: "Invalid orderIds." }, { status: 400 });
    }
    const idFilter = cleanIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
    query = `id=in.(${encodeURIComponent(idFilter)})&payment_status=neq.paid`;
  } else {
    const table = Number(body.table);
    if (!Number.isInteger(table) || table < 1 || table > 99) {
      return NextResponse.json({ error: "Valid table number or orderIds required." }, { status: 400 });
    }
    query = `table_number=eq.${table}&payment_status=neq.paid`;
  }

  const patchRes = await fetch(`${sb.url}/rest/v1/orders?${query}`, {
    method: "PATCH",
    headers: sbHeaders(sb.key, "return=minimal"),
    body: JSON.stringify({ payment_status: "paid" }),
  });

  if (!patchRes.ok) {
    return NextResponse.json({ error: (await patchRes.text()).slice(0, 300) }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
