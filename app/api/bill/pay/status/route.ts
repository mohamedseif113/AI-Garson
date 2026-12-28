import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { getSupabaseAdmin, sbHeaders } from "@/lib/ordersServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const EXPIRY_MS = 15 * 60 * 1000;

type PaymentStatusRow = {
  id: string;
  order_ids: string[];
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "expired";
  failure_reason?: string | null;
  created_at: string;
  paid_at?: string | null;
};

export async function GET(request: Request) {
  const limited = rateLimit(request, "bill-pay-status", 60, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const paymentId = new URL(request.url).searchParams.get("paymentId")?.trim();
  if (!paymentId) {
    return NextResponse.json({ error: "paymentId is required." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const res = await fetch(
    `${sb.url}/rest/v1/payments?id=eq.${encodeURIComponent(paymentId)}&select=id,order_ids,amount,currency,status,failure_reason,created_at,paid_at`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!res.ok) {
    return NextResponse.json({ error: (await res.text()).slice(0, 300) }, { status: 502 });
  }

  const rows = (await res.json()) as PaymentStatusRow[];
  const payment = rows[0];
  if (!payment) {
    return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  }

  let status = payment.status;
  if (status === "pending" && Date.now() - Date.parse(payment.created_at) > EXPIRY_MS) {
    status = "expired";
    await fetch(`${sb.url}/rest/v1/payments?id=eq.${encodeURIComponent(payment.id)}&status=eq.pending`, {
      method: "PATCH",
      headers: sbHeaders(sb.key, "return=minimal"),
      body: JSON.stringify({ status: "expired" }),
    });
    if (Array.isArray(payment.order_ids) && payment.order_ids.length > 0) {
      const idFilter = payment.order_ids.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
      await fetch(
        `${sb.url}/rest/v1/orders?id=in.(${encodeURIComponent(idFilter)})&payment_status=eq.card_pending`,
        {
          method: "PATCH",
          headers: sbHeaders(sb.key, "return=minimal"),
          body: JSON.stringify({ payment_status: "unpaid", payment_method: null }),
        },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    paymentId: payment.id,
    status,
    amount: Number(payment.amount),
    currency: payment.currency || "TRY",
    failureReason: payment.failure_reason ?? null,
    paidAt: payment.paid_at ?? null,
  });
}
