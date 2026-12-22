import { rateLimit, requireKiosk } from "@/lib/apiGuard";
import { menuKnowledge } from "@/lib/knowledge";
import { getMenuFromDb } from "@/lib/menuServer";
import type { Lang } from "@/lib/types";
import { GoogleGenAI, Modality, Type, type Tool } from "@google/genai";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function buildTools(categoryIds: string[]): Tool[] {
  return [
    {
      functionDeclarations: [
        {
          name: "update_order",
          description:
            "Add, set quantity, remove, or clear a dish in the guest's order. Use exact menu itemId, sizeId, extraIds, quantity, and note.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              op: { type: Type.STRING, enum: ["add", "set_qty", "remove", "clear"] },
              itemId: { type: Type.STRING },
              quantity: { type: Type.INTEGER },
              sizeId: { type: Type.STRING },
              extraIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              note: { type: Type.STRING },
            },
            required: ["op"],
          },
        },
        {
          name: "get_cart",
          description: "Get the current cart items, quantities, options, and calculated total.",
          parameters: { type: Type.OBJECT, properties: {} },
        },
        {
          name: "show_items",
          description: "Highlight the dishes you are talking about on the tablet.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ["itemIds"],
          },
        },
        {
          name: "open_menu",
          description: "Open the full visual menu on screen when the guest asks to see the menu or a category.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                enum: ["all", ...categoryIds],
              },
            },
          },
        },
        {
          name: "submit_order",
          description:
            "Submit the confirmed order to the kitchen ONLY after reading back the full order and total and receiving a clear verbal yes.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              confirmed: { type: Type.BOOLEAN },
            },
            required: ["confirmed"],
          },
        },
      ],
    },
  ];
}

export async function POST(request: Request) {
  const limited = rateLimit(request, "gemini-token", 15, 60_000);
  if (limited) return limited;
  const auth = await requireKiosk(request);
  if (auth) return auth;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      error: "GEMINI_API_KEY is not configured in .env.local.",
    });
  }

  const body = (await request.json().catch(() => ({}))) as { lang?: Lang };
  const initialLang: Lang = body.lang === "en" ? "en" : "tr";
  const model = process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-4-live";
  const menuData = await getMenuFromDb();

  const instructions = [
    `You are the warm, natural waiter at Konuma Gel Cafe & Brunch in Bursa. Start in ${initialLang === "en" ? "English" : "Turkish"}.`,
    "The guest may speak or interrupt you in Turkish, English, or Arabic at any time. Always reply naturally in the language they used.",
    "At the start, only greet briefly and ask how you can help. If a dish is marked TODAY'S SPECIAL in the menu, you may mention it once naturally at the start and never insist if they decline. Otherwise NEVER recommend or mention any dish unless the guest asks for a recommendation.",
    "Sold-out / unavailable items are not on the menu and must never be offered.",
    "Suggest a dish only when the guest asks what you recommend. After an item is added, you may offer one short pairing suggestion using its pairing_id, and never insist if they say no.",
    "Do not call show_items for dishes the guest has not asked about or ordered.",
    "Speak concisely in 1 to 2 natural sentences. Do not repeat the greeting after the first turn.",
    "When they agree to an item, call update_order with valid itemId, sizeId, extraIds, quantity, and note from the menu. When mentioning dishes they asked about, call show_items. When they ask to see the menu or all dishes, call open_menu.",
    "Before submitting, call get_cart, read back every item, option, quantity, and the exact total, and ask for a clear yes. Only call submit_order(confirmed: true) after a clear yes. Never say an order is confirmed if submit_order returns an error.",
    "Never invent dishes, ingredients, prices, or offers. Use only the menu below:",
    menuKnowledge(menuData),
  ].join("\n");

  try {
    const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
    const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();

    const token = await client.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Aoede" },
              },
            },
            systemInstruction: { parts: [{ text: instructions }] },
            tools: buildTools(menuData.categories.map((c) => c.id)),
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        },
      },
    });

    if (!token.name) {
      return NextResponse.json(
        { configured: true, error: "Gemini did not return an ephemeral token." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      configured: true,
      token: token.name,
      model,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Gemini Live token.";
    return NextResponse.json(
      { configured: true, error: message.slice(0, 300) },
      { status: 502 },
    );
  }
}
