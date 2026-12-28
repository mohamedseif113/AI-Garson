"use client";

import { money } from "@/lib/format";
import { copy } from "@/lib/i18n";
import { playKaChing, unlockSound } from "@/lib/sound";
import type { CartLine, Lang, PaymentMethod } from "@/lib/types";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";

type BillSummary = {
  ordersCount: number;
  lines: CartLine[];
  total: number;
};

type DoneState = {
  mode: "cash" | "waiter" | "iyzico_paid";
  total: number;
};

type QrState = {
  paymentId: string;
  qrDataUrl: string;
  amount: number;
  expiresAtMs: number;
};

export function BillDialog({
  open,
  table,
  lang,
  onClose,
}: {
  open: boolean;
  table: number;
  lang: Lang;
  onClose: () => void;
}) {
  const ui = copy[lang];
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<BillSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<DoneState | null>(null);
  const [qr, setQr] = useState<QrState | null>(null);
  const [qrStatusError, setQrStatusError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(900);
  const busyRef = useRef(false);
  const chimePlayedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setSummary(null);
      setError(null);
      setDone(null);
      setQr(null);
      setQrStatusError(null);
      setSubmitting(false);
      busyRef.current = false;
      chimePlayedRef.current = false;
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setDone(null);
    setQr(null);
    setQrStatusError(null);
    chimePlayedRef.current = false;

    fetch(`/api/bill/request?table=${table}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          ordersCount?: number;
          lines?: CartLine[];
          total?: number;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || ui.billError);
        }
        if (!cancelled) {
          setSummary({
            ordersCount: data.ordersCount ?? 0,
            lines: data.lines ?? [],
            total: data.total ?? 0,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : ui.billError);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, table, ui.billError]);

  // Countdown + 3s status polling while QR is active
  useEffect(() => {
    if (!open || !qr || qrStatusError || done) return;

    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((qr.expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setQrStatusError(ui.billExpired);
      }
    };
    updateTimer();
    const countdownId = window.setInterval(updateTimer, 1000);

    const pollStatus = async () => {
      try {
        const res = await fetch(`/api/bill/pay/status?paymentId=${encodeURIComponent(qr.paymentId)}`, {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: "pending" | "paid" | "failed" | "expired";
          amount?: number;
          failureReason?: string | null;
        };
        if (!res.ok || !data.ok) return;
        if (data.status === "paid") {
          if (!chimePlayedRef.current) {
            chimePlayedRef.current = true;
            void playKaChing(0.36);
          }
          setDone({ mode: "iyzico_paid", total: data.amount ?? qr.amount });
          setQr(null);
        } else if (data.status === "failed") {
          setQrStatusError(data.failureReason || ui.billPayFailed);
        } else if (data.status === "expired") {
          setQrStatusError(ui.billExpired);
        }
      } catch {
        /* transient poll error; keep polling */
      }
    };

    const pollId = window.setInterval(() => void pollStatus(), 3000);
    return () => {
      window.clearInterval(countdownId);
      window.clearInterval(pollId);
    };
  }, [open, qr, qrStatusError, done, ui.billExpired, ui.billPayFailed]);

  // Return to main kiosk screen after iyzico payment succeeds
  useEffect(() => {
    if (!open || done?.mode !== "iyzico_paid") return;
    const t = window.setTimeout(() => onClose(), 2200);
    return () => window.clearTimeout(t);
  }, [open, done, onClose]);

  if (!open) return null;

  const submitCash = async () => {
    if (busyRef.current || submitting || done) return;
    busyRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/bill/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, paymentMethod: "cash" satisfies PaymentMethod }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        total?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || ui.billError);
      }
      setDone({
        mode: "cash",
        total: typeof data.total === "number" ? data.total : (summary?.total ?? 0),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : ui.billError);
    } finally {
      setSubmitting(false);
      busyRef.current = false;
    }
  };

  const submitCard = async () => {
    if (busyRef.current || submitting || done) return;
    busyRef.current = true;
    setSubmitting(true);
    setError(null);
    setQrStatusError(null);
    void unlockSound();

    try {
      const res = await fetch("/api/bill/pay/card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, lang }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: "iyzico" | "waiter";
        paymentId?: string;
        paymentPageUrl?: string;
        amount?: number;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || ui.billError);
      }

      if (data.mode === "iyzico" && data.paymentId && data.paymentPageUrl) {
        const qrDataUrl = await QRCode.toDataURL(data.paymentPageUrl, {
          width: 280,
          margin: 2,
          color: { dark: "#07090f", light: "#ffffff" },
        });
        const expiresAtMs = data.expiresAt ? Date.parse(data.expiresAt) : Date.now() + 15 * 60 * 1000;
        setSecondsLeft(Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000)));
        setQr({
          paymentId: data.paymentId,
          qrDataUrl,
          amount: typeof data.amount === "number" ? data.amount : (summary?.total ?? 0),
          expiresAtMs,
        });
      } else {
        setDone({
          mode: "waiter",
          total: typeof data.amount === "number" ? data.amount : (summary?.total ?? 0),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : ui.billError);
    } finally {
      setSubmitting(false);
      busyRef.current = false;
    }
  };

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-3xl border border-[#d4af7a]/30 bg-[#10131a] p-6 text-[#f3f6fb] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#d4af7a]">
              {ui.table} {table}
            </p>
            <h2 className="font-display text-2xl">{ui.billTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-full border border-white/15 px-4 text-sm text-[#c7cfe0]"
          >
            {ui.billBack}
          </button>
        </div>

        {done ? (
          <div className="mt-6 text-center">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-emerald-400/70 bg-emerald-500/15 shadow-[0_0_28px_rgba(52,211,153,0.35)]">
              <svg viewBox="0 0 24 24" className="h-9 w-9 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-lg font-semibold text-[#f3f6fb]">
              {done.mode === "cash"
                ? ui.billCashDone
                : done.mode === "iyzico_paid"
                  ? ui.billPaidOk
                  : ui.billCardDone}
            </p>
            <p className="mt-2 text-2xl font-bold text-[#d4af7a]">{money(done.total)}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-6 min-h-12 w-full rounded-full bg-[#d4af7a] px-6 font-semibold text-[#1a1208]"
            >
              {ui.close}
            </button>
          </div>
        ) : qr ? (
          <div className="mt-5 text-center">
            {qrStatusError ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-red-400/35 bg-red-950/60 px-4 py-3 text-sm text-red-100">
                  {qrStatusError}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCard()}
                    className="min-h-12 rounded-full bg-[#d4af7a] px-4 font-semibold text-[#1a1208] disabled:opacity-50"
                  >
                    {ui.billRetry}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-12 rounded-full border border-white/15 px-4 font-semibold text-[#c7cfe0]"
                  >
                    {ui.billBack}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm font-medium text-[#f3f6fb]">{ui.billScanQr}</p>
                <div className="mx-auto mt-4 inline-block rounded-2xl bg-white p-3 shadow-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr.qrDataUrl} alt="iyzico QR" className="h-56 w-56" />
                </div>
                <p className="mt-4 text-2xl font-bold text-[#d4af7a]">{money(qr.amount)}</p>
                <p className="mt-1 text-xs text-[#c7cfe0]">
                  {ui.billWaiting} · {formatCountdown(secondsLeft)}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="mt-5">
            {loading && <p className="py-6 text-center text-sm text-[#c7cfe0]">{ui.billLoading}</p>}

            {!loading && error && (
              <div className="mb-4 rounded-2xl border border-red-400/35 bg-red-950/60 px-4 py-3 text-sm text-red-100">
                {error}
              </div>
            )}

            {!loading && summary && summary.lines.length === 0 && (
              <p className="py-6 text-center text-sm text-[#c7cfe0]">{ui.billEmpty}</p>
            )}

            {!loading && summary && summary.lines.length > 0 && (
              <>
                <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {summary.lines.map((line, idx) => (
                    <li
                      key={`${line.lineId}-${idx}`}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="font-medium">
                          {line.quantity} × {line.name[lang]}
                        </span>
                        {[line.sizeLabel?.[lang], ...(line.extraLabels?.map((l) => l[lang]) ?? []), line.note]
                          .filter(Boolean)
                          .length > 0 && (
                          <span className="block text-xs text-[#c7cfe0]">
                            {[line.sizeLabel?.[lang], ...(line.extraLabels?.map((l) => l[lang]) ?? []), line.note]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-semibold text-[#d4af7a]">
                        {money(line.unitPrice * line.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                  <span className="text-sm text-[#c7cfe0]">{ui.total}</span>
                  <span className="text-xl font-bold text-[#d4af7a]">{money(summary.total)}</span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCash()}
                    className="min-h-12 rounded-full bg-[#d4af7a] px-4 font-semibold text-[#1a1208] disabled:opacity-50"
                  >
                    {ui.billCash}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCard()}
                    className="min-h-12 rounded-full border border-[#d4af7a]/55 bg-[#d4af7a]/15 px-4 font-semibold text-[#f3f6fb] disabled:opacity-50"
                  >
                    {ui.billCard}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
