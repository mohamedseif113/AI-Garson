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

type TableBillRequest = {
  table: number;
  method: "cash" | "card";
  total: number;
  orderIds: string[];
};

export function KitchenBoard({ onClose, menuWarning }: { onClose?: () => void; menuWarning?: string | null }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [remote, setRemote] = useState<"local" | "connected" | "error">("local");
  const [filter, setFilter] = useState<OrderStatus | "active" | "history">("active");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [payingTable, setPayingTable] = useState<number | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  const soundEnabledRef = useRef(false);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const seenBillsRef = useRef<Set<string>>(new Set());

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
      for (const order of sorted) {
        seenIdsRef.current.add(order.id);
        if (order.paymentStatus === "cash_pending" || order.paymentStatus === "card_pending") {
          seenBillsRef.current.add(`${order.id}:${order.paymentStatus}`);
        }
      }
      initializedRef.current = true;
    } else {
      let hasNew = false;
      for (const order of sorted) {
        if (!seenIdsRef.current.has(order.id)) {
          seenIdsRef.current.add(order.id);
          hasNew = true;
        }
        if (order.paymentStatus === "cash_pending" || order.paymentStatus === "card_pending") {
          const billKey = `${order.id}:${order.paymentStatus}`;
          if (!seenBillsRef.current.has(billKey)) {
            seenBillsRef.current.add(billKey);
            hasNew = true;
          }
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
      if (response.status === 401) {
        const errData = (await response.json().catch(() => ({}))) as { pinRequired?: boolean };
        if (errData.pinRequired) {
          setPinRequired(true);
          return;
        }
      }
      const data = (await response.json()) as { configured?: boolean; orders?: Order[]; error?: string };
      if (data.configured && !data.error && data.orders) {
        setPinRequired(false);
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

  const unlockKitchen = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    try {
      const res = await fetch("/api/kitchen-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinInput }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPinError(data.error || "Geçersiz PIN");
        return;
      }
      setPinInput("");
      setPinRequired(false);
      void refresh();
    } catch {
      setPinError("Bağlantı hatası");
    }
  };

  const markPaid = async (table: number, orderIds?: string[]) => {
    if (payingTable !== null) return;
    setPayingTable(table);
    setPayError(null);
    try {
      const res = await fetch("/api/bill/paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderIds?.length ? { orderIds } : { table }),
      });
      if (res.status === 401) {
        setPinRequired(true);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Ödeme güncellenemedi");
      }
      await refresh();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Ödeme güncellenemedi");
    } finally {
      setPayingTable(null);
    }
  };

  const billMap = new Map<number, TableBillRequest>();
  for (const order of orders) {
    if (order.paymentStatus !== "cash_pending" && order.paymentStatus !== "card_pending") continue;
    const existing = billMap.get(order.table);
    const method: "cash" | "card" = order.paymentStatus === "cash_pending" ? "cash" : "card";
    if (!existing) {
      billMap.set(order.table, {
        table: order.table,
        method,
        total: order.total,
        orderIds: [order.id],
      });
    } else {
      existing.total += order.total;
      existing.orderIds.push(order.id);
    }
  }
  const billRequests = [...billMap.values()].sort((a, b) => a.table - b.table);

  const visible = orders.filter((order) => {
    if (filter === "active") return order.status !== "served" || order.paymentStatus === "cash_pending" || order.paymentStatus === "card_pending";
    if (filter === "history") return order.status === "served" && order.paymentStatus !== "cash_pending" && order.paymentStatus !== "card_pending";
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

      {pinRequired && (
        <div className="mx-5 mt-4 rounded-2xl border border-[#d4af7a]/40 bg-[#10131a] p-4">
          <form onSubmit={(e) => void unlockKitchen(e)} className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-[#c7cfe0]">Mutfak / Kasa PIN:</label>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="PIN"
              className="min-h-10 rounded-full border border-white/15 bg-black/50 px-4 text-sm outline-none"
            />
            <button type="submit" className="min-h-10 rounded-full bg-[#d4af7a] px-4 text-sm font-semibold text-[#1a1208]">
              Giriş
            </button>
            {pinError && <span className="text-xs text-red-300">{pinError}</span>}
          </form>
        </div>
      )}

      {payError && (
        <div className="mx-5 mt-4 rounded-2xl border border-red-400/35 bg-red-950/60 px-4 py-2 text-sm text-red-100">
          {payError}
        </div>
      )}

      {billRequests.length > 0 && (
        <section className="mx-5 mt-4 space-y-2">
          {billRequests.map((req) => (
            <div
              key={req.table}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/10 px-4 py-3"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-[#1a1208]">
                  {req.method === "cash" ? "Hesap istendi - Nakit" : "Hesap istendi - Kart"}
                </span>
                <span className="font-display text-xl">Masa {req.table}</span>
                <span className="text-lg font-semibold text-[#d4af7a]">{money(req.total)}</span>
              </div>
              <button
                type="button"
                disabled={payingTable === req.table}
                onClick={() => void markPaid(req.table, req.orderIds)}
                className="min-h-10 rounded-full bg-emerald-400 px-4 text-sm font-semibold text-[#07150e] disabled:opacity-50"
              >
                {payingTable === req.table ? "..." : "Ödendi / Paid"}
              </button>
            </div>
          ))}
        </section>
      )}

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
        {visible.map((order) => {
          const billBadge =
            order.paymentStatus === "cash_pending"
              ? "Hesap istendi - Nakit"
              : order.paymentStatus === "card_pending"
                ? "Hesap istendi - Kart"
                : order.paymentStatus === "paid"
                  ? order.paymentChannel === "iyzico"
                    ? "Kart - Ödendi (iyzico)"
                    : "Ödendi ✓"
                  : null;
          return (
            <article key={order.id} className="rounded-3xl border border-[#d4af7a]/25 bg-white/[0.03] p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-display text-2xl">Masa {order.table}</p>
                  <p className="text-sm text-[#c7cfe0]">
                    {order.id} · {clock(order.createdAt)}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className="rounded-full border border-[#d4af7a]/40 px-3 py-1 text-sm text-[#d4af7a]">{statusLabel[order.status].tr}</span>
                  {billBadge && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        order.paymentStatus === "paid"
                          ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                          : "bg-amber-400 text-[#1a1208]"
                      }`}
                    >
                      {billBadge}
                    </span>
                  )}
                </div>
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
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-lg">{money(order.total)}</p>
                {order.paymentStatus !== "paid" && (
                  <button
                    type="button"
                    disabled={payingTable === order.table}
                    onClick={() => void markPaid(order.table, [order.id])}
                    className="min-h-9 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 disabled:opacity-50"
                  >
                    Ödendi / Paid
                  </button>
                )}
              </div>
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
          );
        })}
      </section>
    </main>
  );
}
