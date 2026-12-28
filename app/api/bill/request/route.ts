import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { computeOrderTotal, getSupabaseAdmin, sbHeaders, type OrderRow } from "@/lib/ordersServer";
import type { CartLine } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function parseTable(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 99) return null;
  return num;
}

export async function GET(request: Request) {
  const limited = rateLimit(request, "bill-get", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const table = parseTable(new URL(request.url).searchParams.get("table"));
  if (!table) {
    return NextResponse.json({ error: "Invalid table number." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const res = await fetch(
    `${sb.url}/rest/v1/orders?table_number=eq.${table}&payment_status=eq.unpaid&select=id,payload,status,payment_status&order=created_at.asc`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!res.ok) {
    return NextResponse.json({ error: (await res.text()).slice(0, 300) }, { status: 502 });
  }

  const rows = (await res.json()) as OrderRow[];
  const lines: CartLine[] = [];
  let total = 0;

  for (const row of rows) {
    if (!row.payload) continue;
    total += computeOrderTotal(row.payload);
    if (Array.isArray(row.payload.lines)) {
      lines.push(...row.payload.lines);
    }
  }

  return NextResponse.json({
    ok: true,
    table,
    ordersCount: rows.length,
    lines,
    total,
  });
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "bill-post", 20, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if ("total" in body || "amount" in body || "price" in body) {
    return NextResponse.json({ error: "Client-supplied amounts are not allowed." }, { status: 400 });
  }

  const table = parseTable(body.table);
  if (!table) {
    return NextResponse.json({ error: "Invalid table number." }, { status: 400 });
  }

  const paymentMethod = body.paymentMethod;
  if (paymentMethod !== "cash" && paymentMethod !== "card") {
    return NextResponse.json({ error: "Invalid payment method. Must be 'cash' or 'card'." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const unpaidRes = await fetch(
    `${sb.url}/rest/v1/orders?table_number=eq.${table}&payment_status=eq.unpaid&select=id,payload`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!unpaidRes.ok) {
    return NextResponse.json({ error: (await unpaidRes.text()).slice(0, 300) }, { status: 502 });
  }

  const rows = (await unpaidRes.json()) as OrderRow[];
  const orderIds = rows.map((r) => r.id).filter((id): id is string => Boolean(id));
  if (orderIds.length === 0) {
    return NextResponse.json({ error: "No unpaid orders found for this table." }, { status: 404 });
  }

  const total = rows.reduce((sum, row) => sum + (row.payload ? computeOrderTotal(row.payload) : 0), 0);
  const paymentStatus = paymentMethod === "cash" ? "cash_pending" : "card_pending";
  const billRequestedAt = new Date().toISOString();

  const idFilter = orderIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
  const patchRes = await fetch(
    `${sb.url}/rest/v1/orders?id=in.(${encodeURIComponent(idFilter)})&payment_status=eq.unpaid`,
    {
      method: "PATCH",
      headers: sbHeaders(sb.key, "return=minimal"),
      body: JSON.stringify({
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        bill_requested_at: billRequestedAt,
      }),
    },
  );

  if (!patchRes.ok) {
    return NextResponse.json({ error: (await patchRes.text()).slice(0, 300) }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    table,
    paymentMethod,
    paymentStatus,
    total,
    billRequestedAt,
    orderIds,
  });
}
