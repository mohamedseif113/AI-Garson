import { rateLimit, requireKiosk, requireKitchen } from "@/lib/apiGuard";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export type ServiceRequest = {
  id: string;
  table: number;
  type: "call_waiter" | "request_bill";
  status: "open" | "done";
  createdAt: string;
};

const requests: ServiceRequest[] = [];

export async function GET(request: Request) {
  const limited = rateLimit(request, "requests-get", 60, 60_000);
  if (limited) return limited;
  const auth = await requireKitchen(request);
  if (auth) return auth;

  return NextResponse.json({ requests: [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "requests-post", 20, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const body = (await request.json().catch(() => ({}))) as { table?: number; type?: string };
  if (body.type !== "call_waiter" && body.type !== "request_bill") {
    return NextResponse.json({ error: "Invalid request type." }, { status: 400 });
  }
  const table = Math.min(99, Math.max(1, Math.floor(Number(body.table) || 1)));
  const item: ServiceRequest = {
    id: `R${Date.now().toString(36).toUpperCase()}`,
    table,
    type: body.type,
    status: "open",
    createdAt: new Date().toISOString(),
  };
  requests.unshift(item);
  if (requests.length > 100) requests.length = 100;
  return NextResponse.json({ ok: true, request: item });
}

export async function PATCH(request: Request) {
  const limited = rateLimit(request, "requests-patch", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKitchen(request);
  if (auth) return auth;

  const body = (await request.json().catch(() => ({}))) as { id?: string; status?: string };
  const target = requests.find((r) => r.id === body.id);
  if (!target || (body.status !== "open" && body.status !== "done")) {
    return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  }
  target.status = body.status;
  return NextResponse.json({ ok: true, request: target });
}
