import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import type { Lang } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function splitChunks(text: string, maxLen = 180): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return [clean];
  const parts = clean.split(/(?<=[.!?،,])\s+/);
  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if (part.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      const words = part.split(" ");
      for (const word of words) {
        if ((current + " " + word).trim().length > maxLen) {
          if (current) chunks.push(current);
          current = word;
        } else {
          current = (current + " " + word).trim();
        }
      }
      continue;
    }
    if ((current + " " + part).trim().length > maxLen) {
      if (current) chunks.push(current);
      current = part;
    } else {
      current = (current + " " + part).trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function fetchFemaleFallbackTts(text: string, lang: Lang): Promise<ArrayBuffer | null> {
  const tl = lang === "en" ? "en" : "tr";
  const chunks = splitChunks(text.slice(0, 800));
  const buffers: Uint8Array[] = [];
  let total = 0;

  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${tl}&client=gtx`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const arr = new Uint8Array(await res.arrayBuffer());
    buffers.push(arr);
    total += arr.byteLength;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const buf of buffers) {
    merged.set(buf, offset);
    offset += buf.byteLength;
  }
  return merged.buffer;
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "tts", 30, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const body = (await request.json()) as { text?: string; lang?: Lang };
  const text = body.text?.trim();
  const lang: Lang = body.lang === "en" ? "en" : "tr";
  if (!text) return NextResponse.json({ configured: true, error: "empty" }, { status: 400 });

  const key = process.env.OPENAI_API_KEY;
  if (key) {
    const model = process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";
    const response = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        voice: lang === "en" ? "coral" : "nova",
        input: text.slice(0, 1200),
        response_format: "mp3",
      }),
    });

    if (response.ok) {
      const audio = await response.arrayBuffer();
      return new NextResponse(audio, {
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "no-store",
        },
      });
    }
  }

  const fallbackAudio = await fetchFemaleFallbackTts(text, lang).catch(() => null);
  if (!fallbackAudio) {
    return NextResponse.json({ configured: false, error: "tts_unavailable" }, { status: 502 });
  }

  return new NextResponse(fallbackAudio, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
    },
  });
}
