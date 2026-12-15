"use client";

import { AvatarStage } from "@/components/AvatarStage";
import { MenuSheet } from "@/components/MenuSheet";
import { OrderSheet } from "@/components/OrderSheet";
import { ProductDialog } from "@/components/ProductDialog";
import { ProductRail } from "@/components/ProductRail";
import { useVoice } from "@/hooks/useVoice";
import { money } from "@/lib/format";
import { copy } from "@/lib/i18n";
import { FEATURED, getItem, unitPrice } from "@/lib/menu";
import { syncOrder } from "@/lib/orders";
import type { CartLine, Category, ChatTurn, Lang, Order } from "@/lib/types";
import { interpret, type WaiterAction } from "@/lib/waiter";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

function lineSignature(itemId: string, sizeId: string | undefined, extraIds: string[], note: string) {
  return [itemId, sizeId ?? "", [...extraIds].sort().join("."), note].join("|");
}

function asAction(action: unknown): WaiterAction | null {
  if (!action || typeof action !== "object") return null;
  const value = action as { type?: string; itemId?: string; quantity?: number; lang?: Lang };
  if (value.type === "add" && value.itemId && getItem(value.itemId)) {
    return { type: "add", itemId: value.itemId, quantity: Math.min(12, Math.max(1, Number(value.quantity) || 1)) };
  }
  if (value.type === "remove" && value.itemId && getItem(value.itemId)) return { type: "remove", itemId: value.itemId };
  if (value.type === "openReview" || value.type === "openCart" || value.type === "openMenu" || value.type === "clearCart") {
    return { type: value.type };
  }
  if ((value.type === "setLang" && value.lang === "tr") || value.lang === "en") return { type: "setLang", lang: value.lang };
  return null;
}

export function Kiosk({ initialTable }: { initialTable: number }) {
  const [lang, setLang] = useState<Lang>("tr");
  const [table, setTable] = useState(initialTable);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuCategory, setMenuCategory] = useState<Category | "all">("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [orderNote, setOrderNote] = useState("");
  const [highlight, setHighlight] = useState<string[]>([]);
  const [tablesOpen, setTablesOpen] = useState(false);
  const [composer, setComposer] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Order | null>(null);
  const linesRef = useRef(lines);
  const langRef = useRef(lang);
  const turnsRef = useRef(turns);
  const offerRef = useRef<string[]>([]);
  const bridgeRef = useRef<{
    apply: (actions: WaiterAction[]) => void;
    setQty: (itemId: string, quantity: number, sizeId?: string, extraIds?: string[], note?: string) => string;
    addItem: (itemId: string, quantity: number, sizeId?: string, extraIds?: string[], note?: string) => string;
    submit: (note?: string) => Promise<string>;
    highlight: (ids: string[]) => void;
    note: (text: string, role: "guest" | "garson") => void;
  }>({
    apply: () => undefined,
    setQty: () => "No change.",
    addItem: () => "No change.",
    submit: async () => "No order.",
    highlight: () => undefined,
    note: () => undefined,
  });
  const handlerRef = useRef<(text: string) => void>(() => undefined);
  const busyRef = useRef(false);
  const [spot, setSpot] = useState(0);
  const ui = copy[lang];

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  const voice = useVoice(lang, (text) => handlerRef.current(text), {
    cart: () => {
      if (!linesRef.current.length) return "Cart is empty.";
      const sum = linesRef.current.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
      const list = linesRef.current
        .map((l) => `${l.quantity}x ${l.name.en} (${l.itemId}${l.sizeId ? `, size=${l.sizeId}` : ""}) @ ${l.unitPrice} TRY`)
        .join("; ");
      return `${list}. Total: ${sum} TRY.`;
    },
    onAction: (action) => {
      if (action.op === "clear") {
        bridgeRef.current.apply([{ type: "clearCart" }]);
        return "Order cleared.";
      }
      if (action.op === "add" && action.itemId && getItem(action.itemId)) {
        return bridgeRef.current.addItem(
          action.itemId,
          Math.min(12, Math.max(1, action.quantity || 1)),
          action.sizeId,
          action.extraIds,
          action.note,
        );
      }
      if (action.op === "set_qty" && action.itemId && getItem(action.itemId)) {
        return bridgeRef.current.setQty(
          action.itemId,
          Math.max(0, Math.min(12, action.quantity ?? 1)),
          action.sizeId,
          action.extraIds,
          action.note,
        );
      }
      if (action.op === "remove" && action.itemId) {
        bridgeRef.current.apply([{ type: "remove", itemId: action.itemId }]);
        return `Removed ${action.itemId}.`;
      }
      return "No change.";
    },
    onSubmitOrder: (note) => bridgeRef.current.submit(note),
    onHighlight: (ids) => bridgeRef.current.highlight(ids),
    onHeard: (text) => bridgeRef.current.note(text, "guest"),
    onSaid: (text) => bridgeRef.current.note(text, "garson"),
  });

  useEffect(() => {
    if (voice.phase === "listening" || voice.phase === "thinking" || voice.phase === "speaking") return;
    const timer = window.setInterval(() => setSpot((current) => (current + 1) % FEATURED.length), 9000);
    return () => window.clearInterval(timer);
  }, [voice.phase]);

  const pushLine = (itemId: string, quantity: number, sizeId?: string, extraIds: string[] = [], note = "") => {
    const item = getItem(itemId);
    if (!item) return;
    const size = item.sizes?.find((choice) => choice.id === sizeId) ?? item.sizes?.[0];
    const chosen = item.extras?.filter((choice) => extraIds.includes(choice.id)) ?? [];
    const signature = lineSignature(item.id, size?.id, chosen.map((choice) => choice.id), note);
    const next: CartLine = {
      lineId: signature,
      itemId: item.id,
      name: item.name,
      image: item.image,
      unitPrice: unitPrice(item, size?.id, chosen.map((choice) => choice.id)),
      quantity,
      sizeId: size?.id,
      sizeLabel: size?.label,
      extraIds: chosen.map((choice) => choice.id),
      extraLabels: chosen.map((choice) => choice.label),
      note,
    };
    setLines((current) => {
      const existing = current.find((line) => line.lineId === signature);
      if (!existing) return [...current, next];
      return current.map((line) =>
        line.lineId === signature ? { ...line, quantity: Math.min(12, line.quantity + quantity) } : line,
      );
    });
  };

  const apply = (actions: WaiterAction[]) => {
    for (const action of actions) {
      if (action.type === "add") pushLine(action.itemId, action.quantity);
      if (action.type === "remove") setLines((current) => current.filter((line) => line.itemId !== action.itemId));
      if (action.type === "clearCart") setLines([]);
      if (action.type === "openMenu") {
        setMenuOpen(true);
        setMenuCategory(action.category ?? "all");
      }
      if (action.type === "openCart") {
        setOrderOpen(true);
        setReview(false);
      }
      if (action.type === "openReview") {
        setOrderOpen(true);
        setReview(true);
      }
      if (action.type === "setLang") setLang(action.lang);
    }
  };

  bridgeRef.current.apply = apply;
  bridgeRef.current.addItem = (itemId, quantity, sizeId, extraIds, note) => {
    const item = getItem(itemId);
    if (!item) return "Item not found.";
    pushLine(itemId, quantity, sizeId, extraIds ?? [], note ?? "");
    return `Added ${quantity}x ${item.name.en}.`;
  };
  bridgeRef.current.setQty = (itemId, quantity) => {
    const item = getItem(itemId);
    if (!item) return "Item not found.";
    if (quantity <= 0) {
      setLines((current) => current.filter((l) => l.itemId !== itemId));
      return `Removed ${item.name.en}.`;
    }
    const exists = linesRef.current.some((l) => l.itemId === itemId);
    if (!exists) {
      pushLine(itemId, quantity);
      return `Added ${quantity}x ${item.name.en}.`;
    }
    setLines((current) => current.map((l) => (l.itemId === itemId ? { ...l, quantity } : l)));
    return `Updated ${item.name.en} quantity to ${quantity}.`;
  };
  bridgeRef.current.highlight = setHighlight;
  bridgeRef.current.note = (text, role) => {
    setTurns((current) => [...current, { id: `${Date.now()}-${role}`, role, text }]);
  };

  handlerRef.current = (text: string) => {
    void (async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      voice.setPhase("thinking");
      const currentLang = langRef.current;
      const local = interpret(text, { lang: currentLang, lines: linesRef.current, offerIds: offerRef.current });
      let reply = local.reply;
      let actions = local.actions;
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            lang: currentLang,
            lines: linesRef.current,
            history: turnsRef.current.slice(-8).map((turn) => ({
              role: turn.role === "guest" ? "user" : "assistant",
              content: turn.text,
            })),
          }),
        });
        const data = (await response.json()) as { configured?: boolean; say?: string; action?: unknown };
        const remote = asAction(data.action);
        if (data.configured && data.say) {
          reply = data.say;
          if (remote) actions = [remote];
        }
      } catch {
        reply = local.reply;
      }
      apply(actions);
      offerRef.current = local.offerIds ?? [];
      setHighlight(local.highlightIds);
      setTurns((current) => [
        ...current,
        { id: `${Date.now()}-g`, role: "guest", text },
        { id: `${Date.now()}-a`, role: "garson", text: reply },
      ]);
      await voice.speak(reply);
      busyRef.current = false;
    })();
  };

  const spotItem = FEATURED[spot % FEATURED.length];
  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const caption = voice.interim
    ? voice.interim
    : voice.phase === "listening"
      ? ui.listening
      : voice.phase === "thinking"
        ? ui.thinking
        : voice.phase === "speaking"
          ? turns.at(-1)?.text ?? ui.speaking
          : `${spotItem.name[lang]}. ${spotItem.description[lang]}`;

  const submitOrder = async (noteOverride?: string) => {
    const currentLines = linesRef.current;
    if (!currentLines.length) return "Cart is empty. Cannot submit an empty order.";
    const orderTotal = currentLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
    const order: Order = {
      id: `A${Date.now().toString(36).toUpperCase()}`,
      table,
      createdAt: new Date().toISOString(),
      status: "pending",
      lines: currentLines,
      total: orderTotal,
      note: noteOverride?.trim() || orderNote,
      lang,
    };
    await syncOrder(order);
    setLines([]);
    setOrderNote("");
    setReview(false);
    setOrderOpen(false);
    setSent(order);
    return JSON.stringify({ orderId: order.id, status: order.status, table: order.table, total: order.total });
  };

  bridgeRef.current.submit = submitOrder;

  const confirm = async () => {
    if (!lines.length || busyRef.current) return;
    busyRef.current = true;
    const orderTotal = total;
    const order: Order = {
      id: `A${Date.now().toString(36).toUpperCase()}`,
      table,
      createdAt: new Date().toISOString(),
      status: "pending",
      lines,
      total: orderTotal,
      note: orderNote,
      lang,
    };
    await syncOrder(order);
    setLines([]);
    setOrderNote("");
    setReview(false);
    setOrderOpen(false);
    setSent(order);
    const reply =
      lang === "tr"
        ? `Sipariş ${order.id} mutfağa iletildi. Masa ${table}. Afiyet olsun.`
        : `Order ${order.id} is with the kitchen. Table ${table}. Enjoy.`;
    setTurns((current) => [...current, { id: `${Date.now()}-a`, role: "garson", text: reply }]);
    await voice.speak(reply);
    busyRef.current = false;
  };

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-[#05070d] text-[#f3f6fb]">
      <section className="relative h-1/2 min-h-0">
        <AvatarStage state={voice.phase} caption={caption} />
        <div className="pointer-events-none absolute inset-x-24 top-3 z-10 text-center drop-shadow-[0_3px_18px_rgba(0,0,0,0.7)]">
          <p className="text-[10px] tracking-[0.28em] text-[#d4af7a]">CAFE & BRUNCH</p>
          <h1 className="font-display text-[clamp(22px,2.6vw,34px)] font-bold tracking-wide">{ui.brand}</h1>
          <p className="text-xs text-white/80">{ui.place}</p>
        </div>
        <div className="absolute left-3 top-4 z-20 flex items-center gap-2">
          <button type="button" onClick={() => setTablesOpen(true)} className="rounded-full border border-white/15 bg-black/35 px-3 py-2 text-sm backdrop-blur">
            {ui.table} {table}
          </button>
        </div>
        <div className="absolute right-3 top-4 z-20 flex rounded-full border border-white/15 bg-black/35 p-1 backdrop-blur">
          {(["tr", "en"] as Lang[]).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              className={`min-h-10 rounded-full px-3 text-sm font-semibold ${lang === code ? "bg-[#d4af7a] text-[#1a1208]" : "text-[#f3f6fb]"}`}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
        {turns.length > 0 && (
          <div className="absolute bottom-14 left-3 z-20 max-w-[70%] space-y-1">
            {turns.slice(-2).map((turn) => (
              <p key={turn.id} className="rounded-2xl bg-black/45 px-3 py-2 text-sm backdrop-blur">
                <span className="mr-2 text-[10px] uppercase tracking-[0.16em] text-[#d4af7a]">{turn.role === "guest" ? (lang === "tr" ? "Siz" : "You") : "Garson"}</span>
                {turn.text}
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="relative flex h-1/2 min-h-0 flex-col bg-[linear-gradient(160deg,#14161d_0%,#0a0c12_55%,#05070d_100%)]">
        <div className="flex items-center justify-between gap-3 px-4 pt-3">
          <div className="min-w-0">
            <button type="button" onClick={() => setMenuOpen(true)} className="min-h-12 rounded-full border border-[#d4af7a]/40 px-5 font-semibold">
              {ui.menu}
            </button>
            <p className="mt-1 truncate text-[11px] text-[#f3f6fb]/55">
              {ui.standby} · {ui.hours}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOrderOpen(true);
              setReview(false);
            }}
            className="min-h-12 rounded-full border border-[#d4af7a]/40 bg-white/[0.04] px-4 font-semibold text-[#d4af7a]"
          >
            {lines.length ? `${ui.order} · ${lines.reduce((sum, line) => sum + line.quantity, 0)} · ${money(total)}` : ui.emptyOrder}
          </button>
        </div>
        <ProductRail items={FEATURED} lang={lang} highlight={highlight.length ? highlight : [spotItem.id]} onOpen={setActiveId} />
        <div className="pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 items-end gap-1">
          {Array.from({ length: 12 }).map((_, index) => (
            <span
              key={index}
              className={`wave-bar ${voice.phase === "listening" || voice.phase === "speaking" ? "on" : ""}`}
              style={{ animationDelay: `${index * 0.07}s` }}
            />
          ))}
        </div>
      </section>

      <div className="fixed bottom-5 left-5 z-30 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setComposer((open) => !open)}
          className="flex h-12 items-center rounded-full border border-white/15 bg-black/50 px-4 text-sm backdrop-blur"
        >
          {ui.type}
        </button>
        {!voice.needsTap && (
          <>
            <span className="flex h-12 items-center gap-2 rounded-full border border-white/15 bg-black/50 px-3.5 text-xs backdrop-blur">
              <span
                className={`h-2 w-2 rounded-full ${
                  voice.phase === "speaking"
                    ? "bg-[#d4af7a]"
                    : voice.phase === "listening"
                      ? "bg-emerald-400"
                      : voice.phase === "thinking"
                        ? "bg-amber-300"
                        : "bg-white/40"
                }`}
              />
              <span>
                {voice.phase === "listening"
                  ? ui.listening
                  : voice.phase === "speaking"
                    ? ui.speaking
                    : voice.phase === "thinking"
                      ? ui.thinking
                      : ui.standby}
              </span>
            </span>
            <button
              type="button"
              onClick={voice.toggleMicMute}
              className={`flex h-12 items-center rounded-full border px-3.5 text-xs backdrop-blur ${
                voice.micMuted ? "border-red-400/50 bg-red-950/60 text-red-200" : "border-white/15 bg-black/50"
              }`}
            >
              {voice.micMuted ? (lang === "tr" ? "Mikrofon Kapalı" : "Mic Muted") : ui.mic}
            </button>
            <button
              type="button"
              onClick={voice.toggleSpeakerMute}
              className={`flex h-12 items-center rounded-full border px-3.5 text-xs backdrop-blur ${
                voice.speakerMuted ? "border-red-400/50 bg-red-950/60 text-red-200" : "border-white/15 bg-black/50"
              }`}
            >
              {voice.speakerMuted ? (lang === "tr" ? "Ses Kapalı" : "Muted") : lang === "tr" ? "Ses" : "Speaker"}
            </button>
            <button
              type="button"
              onClick={voice.endConversation}
              className="flex h-12 items-center rounded-full border border-red-400/40 bg-black/55 px-3.5 text-xs text-red-200 backdrop-blur"
            >
              {lang === "tr" ? "Bitir" : "End"}
            </button>
          </>
        )}
      </div>
      <Link href="/kitchen" className="fixed bottom-6 right-4 z-30 text-xs tracking-[0.18em] text-[#f3f6fb]/45 uppercase">
        {ui.kitchen}
      </Link>

      {composer && (
        <form
          className="fixed bottom-24 left-4 right-4 z-30 mx-auto flex max-w-3xl gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text) return;
            setDraft("");
            setComposer(false);
            handlerRef.current(text);
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={ui.placeholder}
            className="min-h-14 flex-1 rounded-full border border-[#d4af7a]/30 bg-black/70 px-5 outline-none backdrop-blur"
          />
          <button type="submit" className="min-h-14 rounded-full bg-[#d4af7a] px-5 font-semibold text-[#1a1208]">
            {ui.send}
          </button>
        </form>
      )}

      {voice.needsTap && (
        <button
          type="button"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-[radial-gradient(1100px_700px_at_50%_30%,rgba(20,48,79,0.42),rgba(3,6,14,0.62))] px-6 text-center"
          onClick={() => void voice.arm()}
        >
          <span className="start-btn min-h-16 rounded-full bg-[#36454f] px-11 py-5 text-[22px] font-bold text-black">{ui.start}</span>
          <span className="max-w-xs text-sm text-[#c7cfe0]">{ui.startHint}</span>
        </button>
      )}

      {tablesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={() => setTablesOpen(false)}>
          <div className="w-full max-w-md rounded-3xl bg-[#10131a] p-5" onClick={(event) => event.stopPropagation()}>
            <h2 className="font-display mb-4 text-2xl">{ui.chooseTable}</h2>
            <div className="grid grid-cols-6 gap-2">
              {Array.from({ length: 24 }, (_, index) => index + 1).map((number) => (
                <button
                  key={number}
                  type="button"
                  onClick={() => {
                    setTable(number);
                    setTablesOpen(false);
                  }}
                  className={`h-12 rounded-xl ${table === number ? "bg-[#d4af7a] text-[#1a1208]" : "border border-white/10"}`}
                >
                  {number}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {sent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-6">
          <div className="w-full max-w-md rounded-3xl border border-[#d4af7a]/30 bg-[#10131a] p-6 text-center">
            <p className="text-sm uppercase tracking-[0.2em] text-[#d4af7a]">{sent.id}</p>
            <h2 className="font-display mt-2 text-3xl">{ui.sentTitle}</h2>
            <p className="mt-3 text-[#c7cfe0]">{ui.sentBody}</p>
            <p className="mt-2">
              {ui.table} {sent.table} · {money(sent.total)}
            </p>
            <button type="button" onClick={() => setSent(null)} className="mt-5 min-h-12 rounded-full bg-[#d4af7a] px-6 font-semibold text-[#1a1208]">
              {ui.newOrder}
            </button>
          </div>
        </div>
      )}

      <MenuSheet
        open={menuOpen}
        lang={lang}
        category={menuCategory}
        onCategory={setMenuCategory}
        onOpen={(id) => {
          setMenuOpen(false);
          setActiveId(id);
        }}
        onClose={() => setMenuOpen(false)}
      />
      <ProductDialog
        itemId={activeId}
        lang={lang}
        onClose={() => setActiveId(null)}
        onAdd={(itemId, quantity, sizeId, extraIds, note) => {
          pushLine(itemId, quantity, sizeId, extraIds, note);
          setActiveId(null);
          setHighlight([itemId]);
        }}
      />
      <OrderSheet
        open={orderOpen}
        lang={lang}
        lines={lines}
        note={orderNote}
        review={review}
        onNote={setOrderNote}
        onQty={(lineId, quantity) => {
          if (quantity <= 0) setLines((current) => current.filter((line) => line.lineId !== lineId));
          else setLines((current) => current.map((line) => (line.lineId === lineId ? { ...line, quantity: Math.min(12, quantity) } : line)));
        }}
        onRemove={(lineId) => setLines((current) => current.filter((line) => line.lineId !== lineId))}
        onReview={() => setReview(true)}
        onBack={() => setReview(false)}
        onConfirm={() => void confirm()}
        onClose={() => {
          setOrderOpen(false);
          setReview(false);
        }}
      />
    </main>
  );
}
