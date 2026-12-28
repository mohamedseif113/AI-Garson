import { clientIp, rateLimit, requireKiosk } from "@/lib/apiGuard";
import { getIyzicoConfig, initializeCheckoutForm } from "@/lib/iyzico";
import { computeOrderTotal, getSupabaseAdmin, sbHeaders, type OrderRow } from "@/lib/ordersServer";
import type { CartLine } from "@/lib/types";
import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function parseTable(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 99) return null;
  return num;
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "bill-pay-card", 20, 60_000);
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

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const ordersRes = await fetch(
    `${sb.url}/rest/v1/orders?table_number=eq.${table}&payment_status=in.(unpaid,card_pending)&select=id,payload,payment_status`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!ordersRes.ok) {
    return NextResponse.json({ error: (await ordersRes.text()).slice(0, 300) }, { status: 502 });
  }

  const rows = (await ordersRes.json()) as OrderRow[];
  const orderIds = rows.map((r) => r.id).filter((id): id is string => Boolean(id));
  if (orderIds.length === 0) {
    return NextResponse.json({ error: "No unpaid orders found for this table." }, { status: 404 });
  }

  const lines: CartLine[] = [];
  let amount = 0;
  for (const row of rows) {
    if (!row.payload) continue;
    amount += computeOrderTotal(row.payload);
    if (Array.isArray(row.payload.lines)) lines.push(...row.payload.lines);
  }

  if (amount <= 0) {
    return NextResponse.json({ error: "Calculated order amount must be greater than zero." }, { status: 400 });
  }

  const idFilter = orderIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
  const nowIso = new Date().toISOString();

  const markCardPending = async () => {
    const patchRes = await fetch(
      `${sb.url}/rest/v1/orders?id=in.(${encodeURIComponent(idFilter)})&payment_status=in.(unpaid,card_pending)`,
      {
        method: "PATCH",
        headers: sbHeaders(sb.key, "return=minimal"),
        body: JSON.stringify({
          payment_method: "card",
          payment_status: "card_pending",
          bill_requested_at: nowIso,
        }),
      },
    );
    if (!patchRes.ok) {
      throw new Error((await patchRes.text()).slice(0, 300));
    }
  };

  const cfg = getIyzicoConfig();
  if (!cfg) {
    try {
      await markCardPending();
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Database update failed." }, { status: 502 });
    }
    return NextResponse.json({
      ok: true,
      mode: "waiter",
      table,
      amount,
      orderIds,
    });
  }

  const conversationId = `KG-T${table}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
  const basketId = `B-${table}-${Date.now().toString(36)}`;

  let cfInit;
  try {
    cfInit = await initializeCheckoutForm(cfg, {
      table,
      amount,
      conversationId,
      basketId,
      lines,
      clientIp: clientIp(request),
      locale: body.lang === "en" ? "en" : "tr",
    });
  } catch {
    cfInit = null;
  }

  if (!cfInit || cfInit.status !== "success" || !cfInit.token || !cfInit.paymentPageUrl) {
    try {
      await markCardPending();
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Database update failed." }, { status: 502 });
    }
    return NextResponse.json({
      ok: true,
      mode: "waiter",
      table,
      amount,
      orderIds,
    });
  }

  // Expire any older pending payment attempts for this table
  await fetch(`${sb.url}/rest/v1/payments?table_no=eq.${table}&status=eq.pending`, {
    method: "PATCH",
    headers: sbHeaders(sb.key, "return=minimal"),
    body: JSON.stringify({ status: "expired" }),
  }).catch(() => undefined);

  const paymentId = crypto.randomUUID();
  const insertRes = await fetch(`${sb.url}/rest/v1/payments`, {
    method: "POST",
    headers: sbHeaders(sb.key, "return=minimal"),
    body: JSON.stringify({
      id: paymentId,
      table_no: table,
      order_ids: orderIds,
      amount,
      currency: "TRY",
      status: "pending",
      iyzico_token: cfInit.token,
      conversation_id: conversationId,
      payment_page_url: cfInit.paymentPageUrl,
    }),
  });

  if (!insertRes.ok) {
    return NextResponse.json({ error: (await insertRes.text()).slice(0, 300) }, { status: 502 });
  }

  try {
    await markCardPending();
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Database update failed." }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    mode: "iyzico",
    paymentId,
    paymentPageUrl: cfInit.paymentPageUrl,
    table,
    amount,
    orderIds,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  });
}
