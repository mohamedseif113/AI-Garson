import { menuKnowledge } from "@/lib/knowledge";
import type { Lang } from "@/lib/types";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const TOOLS = [
  {
    type: "function",
    name: "update_order",
    description: "Add, set quantity, remove, or clear a dish when the guest agrees. Use a menu id.",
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
    description: "Submit the confirmed order to the kitchen ONLY after reading back the order and getting explicit confirmation from the guest.",
    parameters: {
      type: "object",
      properties: {
        confirmed: { type: "boolean" },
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
    "You are the waiter standing at the table at Konuma Gel Cafe. Speak like a person, in one or two short sentences.",
    "The guest may speak or interrupt you in Turkish or English at any time. Always reply naturally in the language they just used.",
    "If they only greet you or say they want something to eat, recommend one specific house dish, say what is in it, and offer a drink or a second dish that is on the menu. Ask before you add it.",
    "When they agree, call update_order. When you mention dishes, call show_items with their ids.",
    "Before submitting, call get_cart, read back the order and total, and ask for confirmation. Only call submit_order(confirmed: true) after explicit confirmation so the kitchen starts preparing it.",
    "Never invent a dish, a price, an ingredient, or an offer. Use only the menu below.",
    "The guest can interrupt you. Stop and listen.",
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
              eagerness: "high",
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
