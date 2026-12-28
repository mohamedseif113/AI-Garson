"use client";

import { AvatarStage } from "@/components/AvatarStage";
import { BillDialog } from "@/components/BillDialog";
import { KitchenBoard } from "@/components/KitchenBoard";
import { MenuSheet } from "@/components/MenuSheet";
import { OrderSheet } from "@/components/OrderSheet";
import { ProductDialog } from "@/components/ProductDialog";
import { useVoice } from "@/hooks/useVoice";
import { money } from "@/lib/format";
import { copy } from "@/lib/i18n";
import { FALLBACK_CATEGORIES, FALLBACK_MENU, getItem, unitPrice } from "@/lib/menu";
import { syncOrder } from "@/lib/orders";
import { playKaChing, unlockSound } from "@/lib/sound";
import type { CartLine, Category, ChatTurn, Lang, MenuCategory, MenuData, MenuItem, Order } from "@/lib/types";
import type { WaiterAction } from "@/lib/waiter";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

function lineSignature(itemId: string, sizeId: string | undefined, extraIds: string[], note: string) {
  return [itemId, sizeId ?? "", [...extraIds].sort().join("."), note].join("|");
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
  const [billOpen, setBillOpen] = useState(false);
  const [categories, setCategories] = useState<MenuCategory[]>(FALLBACK_CATEGORIES);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(FALLBACK_MENU);
  const [menuWarning, setMenuWarning] = useState<string | null>(null);
  const [composer, setComposer] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Order | null>(null);
  const [kitchenOpen, setKitchenOpen] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [addedNote, setAddedNote] = useState<string | null>(null);
  const addedTimerRef = useRef<number | null>(null);
  const linesRef = useRef(lines);
  const menuItemsRef = useRef(menuItems);
  const categoriesRef = useRef(categories);
  const langRef = useRef(lang);
  const bridgeRef = useRef<{
    apply: (actions: WaiterAction[]) => void;
    addItem: (itemId: string, quantity: number, sizeId?: string, extraIds?: string[], note?: string) => string;
    setQty: (itemId: string, quantity: number, sizeId?: string, extraIds?: string[], note?: string) => string;
    submit: () => Promise<string>;
    highlight: (ids: string[]) => void;
    note: (text: string, role: "guest" | "garson") => void;
  }>({
    apply: () => undefined,
    addItem: () => "No change.",
    setQty: () => "No change.",
    submit: async () => "No order.",
    highlight: () => undefined,
    note: () => undefined,
  });
  const busyRef = useRef(false);
  const ui = copy[lang];

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);
  useEffect(() => {
    menuItemsRef.current = menuItems;
  }, [menuItems]);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  useEffect(() => {
    void (async () => {
      try {
        await fetch("/api/session", { method: "POST" }).catch(() => undefined);
        const res = await fetch("/api/menu", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as MenuData;
        if (Array.isArray(data.categories) && data.categories.length) setCategories(data.categories);
        if (Array.isArray(data.items) && data.items.length) setMenuItems(data.items);
        setMenuWarning(data.source === "fallback" ? (data.warning ?? "Fallback menu active") : null);
      } catch {
        setMenuWarning("Could not load remote menu; using fallback.");
      }
    })();
  }, []);

  const voice = useVoice(lang, {
    cart: () => {
      if (!linesRef.current.length) return "Cart is empty.";
      const sum = linesRef.current.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
      const list = linesRef.current
        .map((l) => `${l.quantity}x ${l.name.tr} / ${l.name.en} (${l.itemId}${l.sizeId ? `, size=${l.sizeId}` : ""}) @ ${l.unitPrice} TRY`)
        .join("; ");
      return `${list}. Total: ${sum} TRY.`;
    },
    onAction: (action) => {
      if (action.op === "clear") {
        bridgeRef.current.apply([{ type: "clearCart" }]);
        return "Order cleared.";
      }
      if (action.op === "add" && action.itemId && getItem(action.itemId, menuItemsRef.current)) {
        return bridgeRef.current.addItem(
          action.itemId,
          Math.min(12, Math.max(1, action.quantity || 1)),
          action.sizeId,
          action.extraIds,
          action.note,
        );
      }
      if (action.op === "set_qty" && action.itemId && getItem(action.itemId, menuItemsRef.current)) {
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
    onSubmitOrder: () => bridgeRef.current.submit(),
    onOpenMenu: (cat) => {
      if (!cat || cat === "all") {
        setMenuCategory("all");
      } else {
        const valid = categoriesRef.current.some((c) => c.id === cat);
        setMenuCategory(valid ? cat : "all");
      }
      setMenuOpen(true);
    },
    onHighlight: (ids) => bridgeRef.current.highlight(ids),
    onHeard: (text) => bridgeRef.current.note(text, "guest"),
    onSaid: (text) => bridgeRef.current.note(text, "garson"),
  });

  const phaseRef = useRef(voice.phase);
  useEffect(() => {
    phaseRef.current = voice.phase;
  }, [voice.phase]);

  const playOrderChime = () => {
    let waited = 0;
    const tryPlay = () => {
      if (phaseRef.current !== "speaking") {
        void playKaChing(0.36);
        return;
      }
      if (waited >= 1800) {
        void playKaChing(0.16);
        return;
      }
      waited += 150;
      window.setTimeout(tryPlay, 150);
    };
    tryPlay();
  };

  useEffect(() => {
    if (!highlight.length) return;
    const timer = window.setTimeout(() => setHighlight([]), 7000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const showAddedLine = (text: string) => {
    setAddedNote(text);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => setAddedNote(null), 3500);
  };

  const pushLine = (itemId: string, quantity: number, sizeId?: string, extraIds: string[] = [], note = "") => {
    const item = getItem(itemId, menuItemsRef.current);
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
    const activeLang = langRef.current;
    showAddedLine(
      activeLang === "tr"
        ? `${quantity} ${item.name.tr} eklendi`
        : `${quantity} ${item.name.en} added`,
    );
  };

  const apply = (actions: WaiterAction[]) => {
    for (const action of actions) {
      if (action.type === "add") {
        pushLine(action.itemId, action.quantity);
        setMenuOpen(false);
      }
      if (action.type === "remove") {
        setLines((current) => current.filter((line) => line.itemId !== action.itemId));
        setMenuOpen(false);
      }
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
    const item = getItem(itemId, menuItemsRef.current);
    if (!item) return "Item not found.";
    pushLine(itemId, quantity, sizeId, extraIds ?? [], note ?? "");
    setMenuOpen(false);
    return `Added ${quantity}x ${item.name.en}.`;
  };
  bridgeRef.current.setQty = (itemId, quantity, sizeId, extraIds, note) => {
    const item = getItem(itemId, menuItemsRef.current);
    if (!item) return "Item not found.";
    setMenuOpen(false);
    if (quantity <= 0) {
      setLines((current) => current.filter((l) => l.itemId !== itemId));
      return `Removed ${item.name.en}.`;
    }
    const exists = linesRef.current.some((l) => l.itemId === itemId);
    if (!exists) {
      pushLine(itemId, quantity, sizeId, extraIds ?? [], note ?? "");
      return `Added ${quantity}x ${item.name.en}.`;
    }
    setLines((current) =>
      current.map((l) => {
        if (l.itemId !== itemId) return l;
        const nextSize = sizeId ? item.sizes?.find((s) => s.id === sizeId) : undefined;
        const nextExtras = extraIds ? item.extras?.filter((e) => extraIds.includes(e.id)) ?? [] : undefined;
        const resolvedSizeId = nextSize ? nextSize.id : l.sizeId;
        const resolvedExtraIds = nextExtras ? nextExtras.map((e) => e.id) : l.extraIds;
        return {
          ...l,
          quantity,
          sizeId: resolvedSizeId,
          sizeLabel: nextSize ? nextSize.label : l.sizeLabel,
          extraIds: resolvedExtraIds,
          extraLabels: nextExtras ? nextExtras.map((e) => e.label) : l.extraLabels,
          note: note !== undefined ? note : l.note,
          unitPrice: unitPrice(item, resolvedSizeId, resolvedExtraIds),
        };
      }),
    );
    return `Updated ${item.name.en} quantity to ${quantity}.`;
  };
  bridgeRef.current.highlight = setHighlight;
  bridgeRef.current.note = (text, role) => {
    setTurns((current) => [...current, { id: `${Date.now()}-${role}`, role, text }]);
  };

  bridgeRef.current.submit = async () => {
    const currentLines = linesRef.current;
    if (!currentLines.length) return "Cart is empty.";
    const orderTotal = currentLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
    const order: Order = {
      id: `A${Date.now().toString(36).toUpperCase()}`,
      table,
      createdAt: new Date().toISOString(),
      status: "pending",
      lines: currentLines,
      total: orderTotal,
      note: orderNote,
      lang,
    };
    const res = await syncOrder(order);
    if (!res.ok) {
      setOrderError(res.error || "Order could not be saved.");
      return `Error saving order: ${res.error || "save failed"}. Do NOT tell the guest it is confirmed; ask them to retry.`;
    }
    const savedOrder = res.order ?? order;
    setOrderError(null);
    setLines([]);
    setOrderNote("");
    setReview(false);
    setOrderOpen(false);
    setSent(savedOrder);
    playOrderChime();
    return `Order ${savedOrder.id} confirmed for table ${savedOrder.table}. Total: ${savedOrder.total} TRY.`;
  };

  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const sideDishes = highlight
    .map((id) => getItem(id, menuItems))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map((item) => ({
      key: item.id,
      id: item.id,
      name: item.name[lang],
      image: item.image,
      imagePosition: item.imagePosition ?? "center",
      price: money(item.price),
    }));
  const lastWaiter = [...turns].reverse().find((t) => t.role === "garson")?.text;
  const caption =
    voice.phase === "listening"
      ? ui.listening
      : voice.phase === "thinking"
        ? ui.thinking
        : voice.phase === "speaking"
          ? lastWaiter ?? ui.speaking
          : lastWaiter ?? ui.hours;

  const confirm = async () => {
    if (!lines.length || busyRef.current) return;
    busyRef.current = true;
    void unlockSound();
    const order: Order = {
      id: `A${Date.now().toString(36).toUpperCase()}`,
      table,
      createdAt: new Date().toISOString(),
      status: "pending",
      lines,
      total,
      note: orderNote,
      lang,
    };
    const res = await syncOrder(order);
    if (!res.ok) {
      setOrderError(res.error || "Order could not be saved.");
      busyRef.current = false;
      return;
    }
    const savedOrder = res.order ?? order;
    setOrderError(null);
    setLines([]);
    setOrderNote("");
    setReview(false);
    setOrderOpen(false);
    setSent(savedOrder);
    playOrderChime();
    const reply =
      lang === "tr"
        ? `Sipariş ${savedOrder.id} mutfağa iletildi. Masa ${table}. Afiyet olsun.`
        : `Order ${savedOrder.id} is with the kitchen. Table ${table}. Enjoy.`;
    setTurns((current) => [...current, { id: `${Date.now()}-a`, role: "garson", text: reply }]);
    busyRef.current = false;
  };

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#05070d] text-[#f3f6fb]">
      <AvatarStage state={voice.phase} caption={caption} addedNote={addedNote} shiftLeft={sideDishes.length > 0} />

      <div className="pointer-events-none absolute inset-x-24 top-3 z-10 text-center drop-shadow-[0_3px_18px_rgba(0,0,0,0.7)]">
        <p className="text-[10px] tracking-[0.28em] text-[#d4af7a]">CAFE & BRUNCH</p>
        <h1 className="font-display text-[clamp(22px,2.6vw,34px)] font-bold tracking-wide">{ui.brand}</h1>
        <p className="text-xs text-white/80">{ui.place}</p>
      </div>
      <div className="absolute start-3 top-4 z-20 flex items-center gap-2">
        <button type="button" onClick={() => setTablesOpen(true)} className="rounded-full border border-white/15 bg-black/35 px-3 py-2 text-sm backdrop-blur">
          {ui.table} {table}
        </button>
      </div>
      <div className="absolute end-3 top-4 z-20 flex rounded-full border border-white/15 bg-black/35 p-1 backdrop-blur">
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

      <AnimatePresence>
        {sideDishes.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute end-3 top-20 bottom-36 z-20 flex w-[92px] flex-col gap-2 overflow-y-auto overscroll-contain pe-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-[112px] md:w-[132px]"
          >
            {sideDishes.map((dish, idx) => (
              <motion.button
                key={dish.key}
                type="button"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 14 }}
                transition={{ duration: 0.22, delay: idx * 0.06 }}
                onClick={() => setActiveId(dish.id)}
                className="flex shrink-0 flex-col items-center gap-1 rounded-2xl border border-[#d4af7a]/45 bg-black/65 p-1.5 text-center shadow-lg backdrop-blur-md transition hover:border-[#d4af7a]"
              >
                {dish.image ? (
                  <img
                    src={dish.image}
                    alt={dish.name}
                    className="aspect-square w-full rounded-xl bg-[#1a1e29] object-cover"
                    style={{ objectPosition: dish.imagePosition }}
                  />
                ) : (
                  <span className="flex aspect-square w-full items-center justify-center rounded-xl bg-[#171b26] text-[#d4af7a]/80">
                    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 12h18" />
                      <path d="M5 12a7 7 0 0 1 14 0" />
                      <path d="M12 5V3" />
                      <path d="M6 16h12" />
                    </svg>
                  </span>
                )}
                <span className="line-clamp-2 w-full text-[11px] font-semibold leading-tight text-[#f8f1e5]">
                  {dish.name}
                </span>
                <span className="text-[10px] font-bold text-[#d4af7a]">{dish.price}</span>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="pointer-events-none absolute inset-x-4 bottom-20 z-20 flex items-center justify-between gap-2">
        <div className="pointer-events-auto min-w-0">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setMenuOpen(true)} className="min-h-12 rounded-full border border-[#d4af7a]/40 bg-black/45 px-4 font-semibold backdrop-blur sm:px-5">
              {ui.menu}
            </button>
            <button
              type="button"
              onClick={() => setBillOpen(true)}
              className="min-h-12 rounded-full border border-emerald-400/45 bg-black/50 px-4 text-sm font-semibold text-emerald-200 backdrop-blur"
            >
              {ui.requestBill}
            </button>
          </div>
          <p className="mt-1 truncate text-[11px] text-[#f3f6fb]/55">{ui.hours}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOrderOpen(true);
            setReview(false);
          }}
          className="pointer-events-auto min-h-12 rounded-full border border-[#d4af7a]/40 bg-black/45 px-4 font-semibold text-[#d4af7a] backdrop-blur"
        >
          {lines.length ? `${ui.order} · ${lines.reduce((sum, line) => sum + line.quantity, 0)} · ${money(total)}` : ui.emptyOrder}
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-end gap-1">
        {Array.from({ length: 12 }).map((_, index) => (
          <span
            key={index}
            className={`wave-bar ${voice.phase === "listening" || voice.phase === "speaking" ? "on" : ""}`}
            style={{ animationDelay: `${index * 0.07}s` }}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={() => setComposer((open) => !open)}
        className="fixed bottom-5 left-5 z-30 flex h-12 items-center rounded-full border border-white/15 bg-black/50 px-4 text-sm backdrop-blur"
      >
        {ui.type}
      </button>
      <button
        type="button"
        onClick={() => setKitchenOpen(true)}
        className="fixed bottom-6 right-4 z-30 text-xs tracking-[0.18em] text-[#f3f6fb]/45 uppercase"
      >
        {ui.kitchen}
      </button>

      {voice.error && (
        <div className="fixed left-1/2 top-20 z-50 flex max-w-md -translate-x-1/2 items-center gap-3 rounded-full border border-red-400/40 bg-red-950/90 px-4 py-2 text-xs text-red-100 shadow-xl backdrop-blur">
          <span>{voice.error}</span>
          <button type="button" onClick={voice.clearError} className="underline">
            {ui.close}
          </button>
        </div>
      )}

      {orderError && (
        <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-red-400/40 bg-red-950/90 px-4 py-2 text-xs text-red-100 shadow-xl backdrop-blur">
          <span>{orderError}</span>
          <button type="button" onClick={() => void confirm()} className="rounded-full bg-[#d4af7a] px-3 py-1 font-semibold text-[#1a1208]">
            {lang === "tr" ? "Tekrar dene" : "Retry"}
          </button>
        </div>
      )}

      {composer && (
        <form
          className="fixed bottom-24 left-4 right-4 z-30 mx-auto flex max-w-3xl gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text) return;
            setDraft("");
            setComposer(false);
            voice.sendText(text);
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
          onClick={() => {
            void unlockSound();
            void voice.arm();
          }}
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
          <div className="w-full max-w-md rounded-3xl border border-[#d4af7a]/30 bg-[#10131a] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-emerald-400/70 bg-emerald-500/15 shadow-[0_0_28px_rgba(52,211,153,0.35)]">
              <svg viewBox="0 0 24 24" className="h-9 w-9 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </div>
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
        categories={categories}
        items={menuItems}
        onCategory={setMenuCategory}
        onOpen={(id) => {
          setMenuOpen(false);
          setActiveId(id);
        }}
        onClose={() => setMenuOpen(false)}
      />
      <ProductDialog
        itemId={activeId}
        items={menuItems}
        lang={lang}
        onClose={() => setActiveId(null)}
        onAdd={(itemId, quantity, sizeId, extraIds, note) => {
          pushLine(itemId, quantity, sizeId, extraIds, note);
          setActiveId(null);
          setMenuOpen(false);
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
      <BillDialog open={billOpen} table={table} lang={lang} onClose={() => setBillOpen(false)} />
      {kitchenOpen && (
        <div className="fixed inset-0 z-50 bg-[#07090f]/95 backdrop-blur-md">
          <KitchenBoard onClose={() => setKitchenOpen(false)} menuWarning={menuWarning} />
        </div>
      )}
    </main>
  );
}
