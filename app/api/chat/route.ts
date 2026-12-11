import { MENU } from "@/lib/menu";
import type { CartLine, Lang } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type ChatBody = {
  text?: string;
  lang?: Lang;
  history?: { role: "user" | "assistant"; content: string }[];
  lines?: CartLine[];
};

export async function POST(request: Request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return NextResponse.json({ configured: false });

  const body = (await request.json()) as ChatBody;
  const text = body.text?.trim();
  if (!text) return NextResponse.json({ configured: true, error: "empty" }, { status: 400 });

  const lang = body.lang === "en" ? "en" : "tr";
  const menu = MENU.map((item) => `${item.id}: ${item.name.en} / ${item.name.tr} (${item.price} TRY)`).join("\n");
  const cart = (body.lines ?? []).map((line) => `${line.quantity} x ${line.itemId}`).join(", ") || "empty";
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.5,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "You are the voice waiter of Konuma Gel Cafe and Brunch in Nalbantoğlu Çarşısı, Bursa.",
            "The guest may order in Turkish or English. Reply in the same language they used.",
            "Address: Albay Bekir Sami Cd. 47/3. Open daily 09:00-02:00. Package phone starts 0545 462. Saturday live music, fix menu optional.",
            "One or two short spoken sentences. No markdown.",
            "Never invent dishes or prices. Use only this menu:",
            menu,
            `Current cart: ${cart}.`,
            'Return JSON: {"say":"...", "action": null | {"type":"add","itemId":"...","quantity":1} | {"type":"remove","itemId":"..."} | {"type":"openReview"} | {"type":"openCart"} | {"type":"openMenu"} }',
            "Do not confirm a kitchen submission yourself. Ask the guest to tap the confirm button.",
          ].join("\n"),
        },
        ...(body.history ?? []).slice(-8),
        { role: "user", content: text },
      ],
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    return NextResponse.json({ configured: true, error: detail.slice(0, 400) }, { status: 502 });
  }

  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const content = payload.choices?.[0]?.message?.content ?? "";
  try {
    const parsed = JSON.parse(content) as { say?: string; action?: unknown };
    return NextResponse.json({ configured: true, say: parsed.say ?? "", action: parsed.action ?? null });
  } catch {
    return NextResponse.json({ configured: true, say: content, action: null });
  }
}
