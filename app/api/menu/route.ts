import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { getMenuFromDb } from "@/lib/menuServer";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = rateLimit(request, "menu-get", 60, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const data = await getMenuFromDb();
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "private, max-age=30",
    },
  });
}
