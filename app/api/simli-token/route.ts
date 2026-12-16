import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_FACE_ID = "c65af549-9105-442a-92a3-dc6c89e34149";

export async function POST(request: Request) {
  const limited = rateLimit(request, "simli-token", 15, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const apiKey = process.env.SIMLI_API_KEY?.trim();
  const faceId = process.env.SIMLI_FACE_ID?.trim() || DEFAULT_FACE_ID;
  if (!apiKey) {
    return NextResponse.json({ configured: false, error: "SIMLI_API_KEY is not configured." });
  }

  try {
    const [tokenRes, iceRes] = await Promise.all([
      fetch("https://api.simli.ai/compose/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-simli-api-key": apiKey,
        },
        body: JSON.stringify({
          faceId,
          handleSilence: true,
          maxSessionLength: 3600,
          maxIdleTime: 3600,
        }),
        cache: "no-store",
      }),
      fetch("https://api.simli.ai/compose/ice", {
        headers: { "x-simli-api-key": apiKey },
        cache: "no-store",
      }),
    ]);

    if (!tokenRes.ok) {
      return NextResponse.json(
        { configured: true, error: `Simli token request failed (${tokenRes.status}).` },
        { status: 502 },
      );
    }

    const token = (await tokenRes.json()) as { session_token?: string };
    const ice = iceRes.ok ? ((await iceRes.json()) as { iceServers?: RTCIceServer[] } | RTCIceServer[]) : [];
    const iceServers = Array.isArray(ice) ? ice : ice.iceServers ?? [];
    if (!token.session_token) {
      return NextResponse.json(
        { configured: true, error: "Simli did not return a session token." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      configured: true,
      session_token: token.session_token,
      iceServers,
    });
  } catch {
    return NextResponse.json(
      { configured: true, error: "Unable to reach Simli token service." },
      { status: 502 },
    );
  }
}
