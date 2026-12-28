import { getIyzicoConfig, retrieveCheckoutForm } from "@/lib/iyzico";
import { getSupabaseAdmin, sbHeaders } from "@/lib/ordersServer";

export const dynamic = "force-dynamic";

type PaymentRow = {
  id: string;
  table_no: number;
  order_ids: string[];
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "expired";
  iyzico_token: string;
  conversation_id: string;
};

function renderPage(ok: boolean, titleTr: string, titleEn: string, detail?: string) {
  const color = ok ? "#34d399" : "#f87171";
  const icon = ok ? "✓" : "✕";
  const html = `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${titleTr}</title>
  <style>
    body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:#07090f;color:#f3f6fb;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
    .card{max-width:420px;width:100%;border:1px solid rgba(212,175,122,.3);background:#10131a;border-radius:24px;padding:32px 24px}
    .badge{width:64px;height:64px;border-radius:999px;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:700;color:${color};border:2px solid ${color};background:rgba(255,255,255,.03)}
    h1{margin:0 0 8px;font-size:24px}
    p{margin:6px 0;color:#c7cfe0;font-size:15px}
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">${icon}</div>
    <h1>${titleTr}</h1>
    <p>${titleEn}</p>
    ${detail ? `<p style="margin-top:12px;font-size:13px;opacity:.8">${detail}</p>` : ""}
  </main>
</body>
</html>`;
  return new Response(html, {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleCallback(token: string | null) {
  if (!token) {
    return renderPage(false, "Ödeme başarısız", "Payment failed", "Missing payment token.");
  }

  const sb = getSupabaseAdmin();
  const cfg = getIyzicoConfig();
  if (!sb || !cfg) {
    return renderPage(false, "Ödeme başarısız", "Payment failed", "Payment gateway is not configured.");
  }

  const payRes = await fetch(
    `${sb.url}/rest/v1/payments?iyzico_token=eq.${encodeURIComponent(token)}&select=id,table_no,order_ids,amount,currency,status,iyzico_token,conversation_id`,
    { headers: sbHeaders(sb.key), cache: "no-store" },
  );
  if (!payRes.ok) {
    return renderPage(false, "Ödeme başarısız", "Payment failed");
  }

  const rows = (await payRes.json()) as PaymentRow[];
  const payment = rows[0];
  if (!payment) {
    return renderPage(false, "Ödeme başarısız", "Payment failed", "Unknown payment token.");
  }

  // Idempotent: already paid
  if (payment.status === "paid") {
    return renderPage(true, "Ödemeniz alındı ✓", "Your payment has been received.");
  }

  const markFailed = async (reason: string) => {
    await fetch(`${sb.url}/rest/v1/payments?id=eq.${encodeURIComponent(payment.id)}&status=eq.pending`, {
      method: "PATCH",
      headers: sbHeaders(sb.key, "return=minimal"),
      body: JSON.stringify({ status: "failed", failure_reason: reason.slice(0, 240) }),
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
  };

  let retrieved;
  try {
    retrieved = await retrieveCheckoutForm(cfg, token, payment.conversation_id);
  } catch (err) {
    await markFailed(err instanceof Error ? err.message : "Retrieve failed");
    return renderPage(false, "Ödeme başarısız", "Payment failed");
  }

  const paidNum = Number(retrieved.paidPrice);
  const expectedNum = Number(payment.amount);
  const amountMatches = Number.isFinite(paidNum) && Math.abs(paidNum - expectedNum) < 0.01;
  const convMatches = retrieved.conversationId === payment.conversation_id;

  if (
    retrieved.status !== "success" ||
    retrieved.paymentStatus !== "SUCCESS" ||
    !convMatches ||
    !amountMatches
  ) {
    const reason =
      !convMatches
        ? "Conversation ID mismatch"
        : !amountMatches
          ? "Amount mismatch"
          : retrieved.errorMessage || retrieved.paymentStatus || "Payment unsuccessful";
    await markFailed(reason);
    return renderPage(false, "Ödeme başarısız", "Payment failed");
  }

  const nowIso = new Date().toISOString();
  await fetch(`${sb.url}/rest/v1/payments?id=eq.${encodeURIComponent(payment.id)}&status=eq.pending`, {
    method: "PATCH",
    headers: sbHeaders(sb.key, "return=minimal"),
    body: JSON.stringify({ status: "paid", paid_at: nowIso }),
  });

  if (Array.isArray(payment.order_ids) && payment.order_ids.length > 0) {
    const idFilter = payment.order_ids.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
    await fetch(
      `${sb.url}/rest/v1/orders?id=in.(${encodeURIComponent(idFilter)})&payment_status=neq.paid`,
      {
        method: "PATCH",
        headers: sbHeaders(sb.key, "return=minimal"),
        body: JSON.stringify({
          payment_status: "paid",
          payment_method: "card",
          payment_channel: "iyzico",
        }),
      },
    );
  }

  return renderPage(true, "Ödemeniz alındı ✓", "Your payment has been received.");
}

export async function POST(request: Request) {
  let token: string | null = null;
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const val = form?.get("token");
    token = typeof val === "string" ? val.trim() : null;
  } else {
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    token = typeof body?.token === "string" ? body.token.trim() : null;
  }
  if (!token) {
    token = new URL(request.url).searchParams.get("token")?.trim() || null;
  }
  return handleCallback(token);
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token")?.trim() || null;
  return handleCallback(token);
}
