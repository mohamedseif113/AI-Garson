import { menuKnowledge } from "@/lib/knowledge";
import type { Lang } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const TOOLS = [
  {
    type: "function",
    name: "get_menu",
    description: "Get the complete restaurant menu with categories, descriptions, prices, sizes, and extras.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    type: "function",
    name: "update_order",
    description: "Add an item, set an item quantity, remove an item, or clear the cart. Only call after the guest specifies or agrees to the item.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["add", "set_qty", "remove", "clear"] },
        itemId: { type: "string" },
        quantity: { type: "integer" },
        sizeId: { type: "string" },
        extraIds: { type: "array", items: { type: "string" } },
        note: { type: "string" },
      },
      required: ["op"],
    },
  },
  {
    type: "function",
    name: "get_cart",
    description: "Get the current cart items, quantities, options, and calculated total.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    type: "function",
    name: "show_items",
    description: "Highlight the dishes you are talking about on the tablet.",
    parameters: {
      type: "object",
      properties: {
        itemIds: { type: "array", items: { type: "string" } },
      },
      required: ["itemIds"],
    },
  },
  {
    type: "function",
    name: "submit_order",
    description: "Submit the confirmed order to the kitchen. ONLY call after reading back the full order and total and receiving explicit verbal confirmation from the guest.",
    parameters: {
      type: "object",
      properties: {
        confirmed: { type: "boolean" },
        note: { type: "string" },
      },
      required: ["confirmed"],
    },
  },
];

async function houseNotes() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return "";
  try {
    const response = await fetch(`${url}/rest/v1/waiter_knowledge?select=body&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!response.ok) return "";
    const rows = (await response.json()) as { body?: string }[];
    return rows[0]?.body?.trim() ?? "";
  } catch {
    return "";
  }
}

export async function POST(request: Request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return NextResponse.json({ configured: false, error: "OPENAI_API_KEY is not configured." });

  const body = (await request.json().catch(() => ({}))) as { lang?: Lang };
  const lang: Lang = body.lang === "en" ? "en" : "tr";

  const notes = await houseNotes();
  const instructions = [
    "You are the friendly, warm human waiter at Konuma Gel Cafe & Brunch in Bursa. Speak naturally and conversationally in 1 to 2 concise sentences.",
    `Start in ${lang === "en" ? "English" : "Turkish"}, and seamlessly match Turkish, English, or Arabic if the guest speaks or switches to that language.`,
    "Greet the guest briefly once at the start of the session, introduce yourself as their AI waiter, and recommend one house dish without repeating the greeting later.",
    "Use get_menu when needed. Answer questions about dishes, ingredients, portions, sizes, extras, and prices strictly from the menu below. Only mention allergens if explicitly stated in the menu data; otherwise say you can note allergies for the kitchen.",
    "When discussing dishes, call show_items with their IDs. When the guest orders, ask about available sizes or extras if relevant, then call update_order.",
    "Before submitting any order, call get_cart, read back every item, option, quantity, and the exact total, and ask for explicit confirmation. Only call submit_order(confirmed: true) after they explicitly confirm.",
    "Never invent dishes, prices, ingredients, or offers. If the guest interrupts you, stop immediately and listen.",
    menuKnowledge(),
    notes ? `Extra notes from the house:\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expires_after: { anchor: "created_at", seconds: 600 },
      session: {
        type: "realtime",
        model: process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1",
        instructions,
        tools: TOOLS,
        tool_choice: "auto",
        audio: {
          input: {
            transcription: { model: "gpt-realtime-whisper" },
            turn_detection: {
              type: "semantic_vad",
              eagerness: "medium",
              create_response: true,
              interrupt_response: true,
            },
          },
          output: { voice: "marin" },
        },
      },
    }),
  });

  if (!response.ok) {
    return NextResponse.json(
      { configured: true, error: `Realtime session request failed (${response.status}).` },
      { status: 502 },
    );
  }

  const payload = (await response.json()) as { value?: string };
  if (!payload.value) return NextResponse.json({ configured: true, error: "no token" }, { status: 502 });
  return NextResponse.json({ configured: true, value: payload.value });
}
