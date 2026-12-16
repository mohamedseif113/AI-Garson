import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const limited = rateLimit(request, "stt", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const key = process.env.OPENAI_API_KEY;
  if (!key) return NextResponse.json({ configured: false });

  const form = await request.formData();
  const audio = form.get("audio");
  const lang = form.get("lang") === "en" ? "en" : "tr";
  if (!(audio instanceof File) || audio.size < 400) {
    return NextResponse.json({ configured: true, error: "empty" }, { status: 400 });
  }

  const body = new FormData();
  body.append("file", audio, audio.name || "speech.webm");
  body.append("model", "whisper-1");
  body.append("language", lang);

  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  });
  if (!response.ok) return NextResponse.json({ configured: true, error: "upstream" }, { status: 502 });

  const data = (await response.json()) as { text?: string };
  return NextResponse.json({ configured: true, text: (data.text ?? "").trim() });
}
