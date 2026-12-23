"use client";

import { clock, money } from "@/lib/format";
import { statusLabel } from "@/lib/i18n";
import { readOrders, syncStatus } from "@/lib/orders";
import { playKaChing, unlockSound } from "@/lib/sound";
import type { Order, OrderStatus } from "@/lib/types";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const FLOW: OrderStatus[] = ["pending", "preparing", "ready", "served"];
const SOUND_KEY = "ai-garson.kitchen-sound.v1";

export function KitchenBoard({ onClose, menuWarning }: { onClose?: () => void; menuWarning?: string | null }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [remote, setRemote] = useState<"local" | "connected" | "error">("local");
  const [filter, setFilter] = useState<OrderStatus | "active" | "history">("active");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundEnabledRef = useRef(false);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_KEY) === "1";
      soundEnabledRef.current = saved;
      setSoundEnabled(saved);
    } catch {
      /* ignore */
    }
  }, []);

  const toggleSound = async () => {
    const next = !soundEnabledRef.current;
    if (next) await unlockSound();
    soundEnabledRef.current = next;
    setSoundEnabled(next);
    try {
      window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  const applyOrders = (nextList: Order[]) => {
    const sorted = [...nextList].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!initializedRef.current) {
      for (const order of sorted) seenIdsRef.current.add(order.id);
      initializedRef.current = true;
    } else {
      let hasNew = false;
      for (const order of sorted) {
        if (!seenIdsRef.current.has(order.id)) {
          seenIdsRef.current.add(order.id);
          hasNew = true;
        }
      }
      if (hasNew && soundEnabledRef.current) {
        void playKaChing(0.42);
      }
    }
    setOrders(sorted);
  };

  const refresh = async () => {
    const local = readOrders();
    try {
      const response = await fetch("/api/orders", { cache: "no-store" });
      const data = (await response.json()) as { configured?: boolean; orders?: Order[]; error?: string };
      if (data.configured && !data.error && data.orders) {
        const merged = new Map<string, Order>();
        for (const order of [...data.orders, ...local]) merged.set(order.id, merged.get(order.id) ?? order);
        applyOrders([...merged.values()]);
        setRemote("connected");
        return;
      }
      setRemote(data.configured && data.error ? "error" : "local");
    } catch {
      setRemote("local");
    }
    applyOrders(local);
  };

  useEffect(() => {
    const onRefresh = () => void refresh();
    const timer = window.setInterval(onRefresh, 3000);
    window.addEventListener("storage", onRefresh);
    window.addEventListener("ai-garson-orders", onRefresh);
    void refresh();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", onRefresh);
      window.removeEventListener("ai-garson-orders", onRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = orders.filter((order) => {
    if (filter === "active") return order.status !== "served";
    if (filter === "history") return order.status === "served";
    return order.status === filter;
  });

  return (
    <main className="h-dvh overflow-y-auto bg-[#07090f] text-[#f3f6fb]">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#07090f]/90 px-5 py-4 backdrop-blur">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-[#d4af7a]">Konuma Gel</p>
          <h1 className="font-display text-3xl">Mutfak</h1>
        </div>
        <div className="text-right">
          <p className="text-sm text-[#c7cfe0]">
            {remote === "connected" ? "Supabase bağlı" : remote === "error" ? "Veritabanı yanıt vermiyor, tablet kayıtları gösteriliyor" : "Bu tabletteki siparişler"}
          </p>
          {menuWarning && (
            <p className="mt-0.5 text-xs text-amber-300/90">
              Menü yedeği aktif ({menuWarning})
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleSound()}
            className={`min-h-11 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
              soundEnabled
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                : "border-white/15 bg-white/[0.04] text-[#c7cfe0]"
            }`}
          >
            {soundEnabled ? "الصوت مفعّل · Ses Açık ✓" : "تفعيل الصوت · Ses Kapalı"}
          </button>
          {onClose ? (
            <button type="button" onClick={onClose} className="min-h-11 rounded-full border border-[#d4af7a]/40 px-4 py-2 text-sm">
              Garson
            </button>
          ) : (
            <Link href="/" className="min-h-11 rounded-full border border-[#d4af7a]/40 px-4 py-2 text-sm">
              Garson
            </Link>
          )}
        </div>
      </header>
      <div className="flex gap-2 overflow-x-auto px-5 py-4">
        {(["active", "pending", "preparing", "ready", "served", "history"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setFilter(item)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm ${filter === item ? "bg-[#d4af7a] text-[#1a1208]" : "border border-white/15"}`}
          >
            {item === "active" ? "Açık" : item === "history" ? "Geçmiş" : statusLabel[item].tr}
          </button>
        ))}
      </div>
      <section className="grid gap-4 px-5 pb-10 md:grid-cols-2 xl:grid-cols-3">
        {visible.length === 0 && <p className="text-[#c7cfe0]">Bu görünümde sipariş yok.</p>}
        {visible.map((order) => (
          <article key={order.id} className="rounded-3xl border border-[#d4af7a]/25 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-2xl">Masa {order.table}</p>
                <p className="text-sm text-[#c7cfe0]">
                  {order.id} · {clock(order.createdAt)}
                </p>
              </div>
              <span className="rounded-full border border-[#d4af7a]/40 px-3 py-1 text-sm text-[#d4af7a]">{statusLabel[order.status].tr}</span>
            </div>
            <ul className="mt-4 space-y-2">
              {order.lines.map((line) => (
                <li key={line.lineId} className="flex justify-between gap-3 text-sm">
                  <span>
                    {line.quantity} × {line.name.tr}
                    {[line.sizeLabel?.tr, ...line.extraLabels.map((label) => label.tr), line.note].filter(Boolean).length > 0 && (
                      <span className="block text-[#c7cfe0]">
                        {[line.sizeLabel?.tr, ...line.extraLabels.map((label) => label.tr), line.note].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="text-[#d4af7a]">{money(line.unitPrice * line.quantity)}</span>
                </li>
              ))}
            </ul>
            {order.note && <p className="mt-3 text-sm text-[#c7cfe0]">Not: {order.note}</p>}
            <p className="mt-3 text-lg">{money(order.total)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {FLOW.map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={order.status === status}
                  onClick={() => {
                    void syncStatus(order.id, status).then(() => refresh());
                  }}
                  className="min-h-11 rounded-full border border-white/15 text-sm disabled:bg-[#d4af7a] disabled:text-[#1a1208]"
                >
                  {statusLabel[status].tr}
                </button>
              ))}
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
