"use client";

import { money } from "@/lib/format";
import { copy } from "@/lib/i18n";
import type { CartLine, Lang } from "@/lib/types";
import { AnimatePresence, motion } from "framer-motion";

export function OrderSheet({
  open,
  lang,
  lines,
  note,
  review,
  onNote,
  onQty,
  onRemove,
  onReview,
  onBack,
  onConfirm,
  onClose,
}: {
  open: boolean;
  lang: Lang;
  lines: CartLine[];
  note: string;
  review: boolean;
  onNote: (note: string) => void;
  onQty: (lineId: string, quantity: number) => void;
  onRemove: (lineId: string) => void;
  onReview: () => void;
  onBack: () => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ui = copy[lang];
  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[#d4af7a]/25 bg-[#0c0f16] shadow-2xl"
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
        >
          <div className="flex items-center justify-between px-5 py-5">
            <h2 className="font-display text-3xl">{review ? ui.review : ui.order}</h2>
            <button type="button" onClick={onClose} className="rounded-full border border-white/15 px-3 py-2 text-sm">
              {ui.close}
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-5">
            {lines.length === 0 && <p className="text-[#c7cfe0]">{ui.cartEmpty}</p>}
            {lines.map((line) => (
              <div key={line.lineId} className="flex gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                {line.image ? (
                  <img src={line.image} alt={line.name[lang]} className="h-16 w-16 shrink-0 rounded-xl bg-[#2a2a2a] object-cover" />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[#1d2230] text-sm font-bold text-[#d4af7a]">
                    {line.name[lang].slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-display text-lg">{line.name[lang]}</p>
                  <p className="text-sm text-[#c7cfe0]">
                    {[line.sizeLabel?.[lang], ...line.extraLabels.map((label) => label[lang]), line.note].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-1 text-[#d4af7a]">{money(line.unitPrice * line.quantity)}</p>
                </div>
                {!review && (
                  <div className="flex flex-col items-end gap-2">
                    <div className="flex items-center gap-2">
                      <button type="button" className="h-9 w-9 rounded-full border border-white/15" onClick={() => onQty(line.lineId, line.quantity - 1)}>
                        −
                      </button>
                      <span>{line.quantity}</span>
                      <button type="button" className="h-9 w-9 rounded-full border border-white/15" onClick={() => onQty(line.lineId, line.quantity + 1)}>
                        +
                      </button>
                    </div>
                    <button type="button" className="text-xs text-red-300" onClick={() => onRemove(line.lineId)}>
                      {ui.remove}
                    </button>
                  </div>
                )}
                {review && <span className="text-lg">{line.quantity}</span>}
              </div>
            ))}
            <label className="block pt-2">
              <span className="mb-2 block text-sm uppercase tracking-[0.16em] text-[#d4af7a]">{ui.orderNote}</span>
              <textarea
                value={note}
                onChange={(event) => onNote(event.target.value)}
                rows={2}
                disabled={review}
                className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 outline-none disabled:opacity-70"
              />
            </label>
          </div>
          <div className="space-y-3 border-t border-white/10 p-5">
            <div className="flex items-center justify-between text-xl">
              <span>{ui.total}</span>
              <span className="font-semibold text-[#d4af7a]">{money(total)}</span>
            </div>
            {!review ? (
              <button
                type="button"
                disabled={!lines.length}
                onClick={onReview}
                className="min-h-14 w-full rounded-full bg-[#d4af7a] font-semibold text-[#1a1208] disabled:opacity-40"
              >
                {ui.review}
              </button>
            ) : (
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <button type="button" onClick={onBack} className="min-h-14 rounded-full border border-white/15 px-5">
                  {ui.back}
                </button>
                <button type="button" onClick={onConfirm} className="min-h-14 rounded-full bg-[#d4af7a] font-semibold text-[#1a1208]">
                  {ui.confirm}
                </button>
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
