import { rateLimit, requireKiosk, requireKitchen } from "@/lib/apiGuard";
import { getItem, unitPrice } from "@/lib/menu";
import { getMenuFromDb } from "@/lib/menuServer";
import { getSupabaseAdmin, sbHeaders, type OrderRow } from "@/lib/ordersServer";
import type { Order, OrderStatus } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const STATUSES: OrderStatus[] = ["pending", "preparing", "ready", "served"];

function fromRow(row: OrderRow): Order | null {
  if (!row.payload) return null;
  return {
    ...row.payload,
    status: row.status ?? row.payload.status,
    paymentMethod: row.payment_method ?? row.payload.paymentMethod ?? null,
    paymentStatus: row.payment_status ?? row.payload.paymentStatus ?? "unpaid",
    paymentChannel: row.payment_channel ?? row.payload.paymentChannel ?? null,
    billRequestedAt: row.bill_requested_at ?? row.payload.billRequestedAt ?? null,
  };
}

export async function GET(request: Request) {
  const limited = rateLimit(request, "orders-get", 60, 60_000);
  if (limited) return limited;
  const auth = await requireKitchen(request);
  if (auth) return auth;

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ configured: false, orders: [] });

  let response = await fetch(
    `${sb.url}/rest/v1/orders?select=payload,status,payment_method,payment_status,payment_channel,bill_requested_at&order=created_at.desc`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!response.ok && response.status === 400) {
    response = await fetch(`${sb.url}/rest/v1/orders?select=payload,status&order=created_at.desc`, {
      headers: sbHeaders(sb.key),
      cache: "no-store",
    });
  }
  if (!response.ok) {
    return NextResponse.json(
      { configured: true, orders: [], error: (await response.text()).slice(0, 400) },
      { status: 502 },
    );
  }
  const rows = (await response.json()) as OrderRow[];
  return NextResponse.json({ configured: true, orders: rows.map(fromRow).filter(Boolean) });
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "orders-post", 20, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const raw = (await request.json().catch(() => null)) as Order | null;
  if (!raw?.id || !Array.isArray(raw.lines) || raw.lines.length === 0) {
    return NextResponse.json({ configured: Boolean(getSupabaseAdmin()), saved: false, error: "invalid order" }, { status: 400 });
  }

  const menuData = await getMenuFromDb();
  const validatedLines = [];
  for (const line of raw.lines) {
    const item = getItem(line.itemId, menuData.items);
    if (!item) {
      return NextResponse.json(
        { configured: Boolean(getSupabaseAdmin()), saved: false, error: `unknown item: ${line.itemId}` },
        { status: 400 },
      );
    }
    const quantity = Math.min(12, Math.max(1, Math.floor(Number(line.quantity) || 1)));
    const size = item.sizes?.find((s) => s.id === line.sizeId) ?? item.sizes?.[0];
    const extraIds = Array.isArray(line.extraIds)
      ? line.extraIds.filter((id) => item.extras?.some((e) => e.id === id))
      : [];
    const chosenExtras = item.extras?.filter((e) => extraIds.includes(e.id)) ?? [];
    const price = unitPrice(item, size?.id, extraIds);
    validatedLines.push({
      ...line,
      name: item.name,
      image: item.image,
      quantity,
      sizeId: size?.id,
      sizeLabel: size?.label,
      extraIds,
      extraLabels: chosenExtras.map((e) => e.label),
      unitPrice: price,
      note: typeof line.note === "string" ? line.note.slice(0, 200) : "",
    });
  }

  const total = validatedLines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const order: Order = {
    ...raw,
    table: Math.min(99, Math.max(1, Math.floor(Number(raw.table) || 1))),
    lines: validatedLines,
    total,
    status: STATUSES.includes(raw.status) ? raw.status : "pending",
    note: typeof raw.note === "string" ? raw.note.slice(0, 300) : "",
    lang: raw.lang === "en" ? "en" : "tr",
  };

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ configured: false, saved: true, order });

  const response = await fetch(`${sb.url}/rest/v1/orders`, {
    method: "POST",
    headers: sbHeaders(sb.key, "resolution=merge-duplicates,return=minimal"),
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
  return NextResponse.json({ configured: true, saved: true, order });
}

export async function PATCH(request: Request) {
  const limited = rateLimit(request, "orders-patch", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKitchen(request);
  if (auth) return auth;

  const body = (await request.json()) as { id?: string; status?: OrderStatus };
  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ configured: false, saved: false });
  if (!body.id || !body.status || !STATUSES.includes(body.status)) {
    return NextResponse.json({ configured: true, error: "invalid update" }, { status: 400 });
  }

  const current = await fetch(`${sb.url}/rest/v1/orders?id=eq.${encodeURIComponent(body.id)}&select=payload`, {
    headers: sbHeaders(sb.key),
    cache: "no-store",
  });
  const rows = current.ok ? ((await current.json()) as { payload?: Order }[]) : [];
  const payload = rows[0]?.payload ? { ...rows[0].payload, status: body.status } : undefined;

  const response = await fetch(`${sb.url}/rest/v1/orders?id=eq.${encodeURIComponent(body.id)}`, {
    method: "PATCH",
    headers: sbHeaders(sb.key, "return=minimal"),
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
