import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FACE_ID = process.env.SIMLI_FACE_ID || "c65af549-9105-442a-92a3-dc6c89e34149";

export async function POST() {
  const apiKey = process.env.SIMLI_API_KEY;
  if (!apiKey) return NextResponse.json({ configured: false });

  try {
    const [tokenRes, iceRes] = await Promise.all([
      fetch("https://api.simli.ai/compose/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-simli-api-key": apiKey,
        },
        body: JSON.stringify({
          faceId: FACE_ID,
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
      return NextResponse.json({ configured: false }, { status: 502 });
    }

    const token = (await tokenRes.json()) as { session_token?: string };
    const ice = iceRes.ok ? ((await iceRes.json()) as { iceServers?: RTCIceServer[] } | RTCIceServer[]) : [];
    const iceServers = Array.isArray(ice) ? ice : ice.iceServers ?? [];
    if (!token.session_token) return NextResponse.json({ configured: false }, { status: 502 });

    return NextResponse.json({
      configured: true,
      session_token: token.session_token,
      iceServers,
    });
  } catch {
    return NextResponse.json({ configured: false }, { status: 502 });
  }
}
