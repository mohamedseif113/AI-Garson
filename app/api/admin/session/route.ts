import { adminConfigError, isAdminAuthenticated } from "@/lib/adminAuth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfgErr = adminConfigError();
  if (cfgErr) {
    return NextResponse.json({ authenticated: false, misconfigured: cfgErr }, { status: 503 });
  }
  const check = await isAdminAuthenticated();
  return NextResponse.json({ authenticated: check.ok });
}
