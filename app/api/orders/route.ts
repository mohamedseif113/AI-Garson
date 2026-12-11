import type { Order, OrderStatus } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const STATUSES: OrderStatus[] = ["pending", "preparing", "ready", "served"];

function supabase() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

function headers(key: string, prefer?: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...(prefer ? { Prefer: prefer } : {}),
  };
}

function fromRow(row: { payload?: Order; status?: OrderStatus }): Order | null {
  if (!row.payload) return null;
  return { ...row.payload, status: row.status ?? row.payload.status };
}

export async function GET() {
  const sb = supabase();
  if (!sb) return NextResponse.json({ configured: false, orders: [] });

  const response = await fetch(`${sb.url}/rest/v1/orders?select=payload,status&order=created_at.desc`, {
    headers: headers(sb.key),
    cache: "no-store",
  });
  if (!response.ok) {
    return NextResponse.json(
      { configured: true, orders: [], error: (await response.text()).slice(0, 400) },
      { status: 502 },
    );
  }
  const rows = (await response.json()) as { payload?: Order; status?: OrderStatus }[];
  return NextResponse.json({ configured: true, orders: rows.map(fromRow).filter(Boolean) });
}

export async function POST(request: Request) {
  const order = (await request.json()) as Order;
  const sb = supabase();
  if (!sb) return NextResponse.json({ configured: false, saved: false });
  if (!order?.id || !Array.isArray(order.lines)) {
    return NextResponse.json({ configured: true, error: "invalid order" }, { status: 400 });
  }

  const response = await fetch(`${sb.url}/rest/v1/orders`, {
    method: "POST",
    headers: headers(sb.key, "resolution=merge-duplicates,return=minimal"),
    body: JSON.stringify({
      id: order.id,
      table_number: order.table,
      status: order.status,
      payload: order,
      created_at: order.createdAt,
    }),
  });

  if (!response.ok) {
    return NextResponse.json(
      { configured: true, saved: false, error: (await response.text()).slice(0, 400) },
      { status: 502 },
    );
  }
  return NextResponse.json({ configured: true, saved: true });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as { id?: string; status?: OrderStatus };
  const sb = supabase();
  if (!sb) return NextResponse.json({ configured: false, saved: false });
  if (!body.id || !body.status || !STATUSES.includes(body.status)) {
    return NextResponse.json({ configured: true, error: "invalid update" }, { status: 400 });
  }

  const current = await fetch(`${sb.url}/rest/v1/orders?id=eq.${encodeURIComponent(body.id)}&select=payload`, {
    headers: headers(sb.key),
    cache: "no-store",
  });
  const rows = current.ok ? ((await current.json()) as { payload?: Order }[]) : [];
  const payload = rows[0]?.payload ? { ...rows[0].payload, status: body.status } : undefined;

  const response = await fetch(`${sb.url}/rest/v1/orders?id=eq.${encodeURIComponent(body.id)}`, {
    method: "PATCH",
    headers: headers(sb.key, "return=minimal"),
    body: JSON.stringify({ status: body.status, ...(payload ? { payload } : {}) }),
  });

  if (!response.ok) {
    return NextResponse.json(
      { configured: true, saved: false, error: (await response.text()).slice(0, 400) },
      { status: 502 },
    );
  }
  return NextResponse.json({ configured: true, saved: true });
}
