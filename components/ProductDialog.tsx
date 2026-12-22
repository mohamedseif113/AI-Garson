"use client";

import { money } from "@/lib/format";
import { copy } from "@/lib/i18n";
import { FALLBACK_MENU, getItem, unitPrice } from "@/lib/menu";
import type { Lang, MenuItem } from "@/lib/types";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

export function ProductDialog({
  itemId,
  items = FALLBACK_MENU,
  lang,
  onClose,
  onAdd,
}: {
  itemId: string | null;
  items?: MenuItem[];
  lang: Lang;
  onClose: () => void;
  onAdd: (itemId: string, quantity: number, sizeId: string | undefined, extraIds: string[], note: string) => void;
}) {
  const item = itemId ? getItem(itemId, items) : undefined;
  const ui = copy[lang];
  const [sizeId, setSizeId] = useState<string | undefined>(item?.sizes?.[0]?.id);
  const [extras, setExtras] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");

  useEffect(() => {
    setSizeId(item?.sizes?.[0]?.id);
    setExtras([]);
    setQuantity(1);
    setNote("");
  }, [item]);

  const price = item ? unitPrice(item, sizeId, extras) * quantity : 0;

  return (
    <AnimatePresence>
      {item && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div
            className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[#d4af7a]/30 bg-[#10131a] shadow-2xl"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
          >
            {item.image && (
              <img
                src={item.image}
                alt={item.name[lang]}
                className="block h-52 w-full bg-[#2a2a2a] object-cover md:h-64"
                style={{ objectPosition: item.imagePosition ?? "center" }}
              />
            )}
            <div className="space-y-5 p-5 md:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-3xl text-[#f8f1e5]">{item.name[lang]}</h3>
                  <p className="mt-2 text-[#c7cfe0]">{item.description[lang]}</p>
                  <p className="mt-1 text-sm text-[#f3f6fb]/50">{item.portion}</p>
                </div>
                <button type="button" onClick={onClose} className="rounded-full border border-white/15 px-3 py-2 text-sm">
                  {ui.close}
                </button>
              </div>

              {item.sizes && (
                <fieldset>
                  <legend className="mb-2 text-sm uppercase tracking-[0.18em] text-[#d4af7a]">{ui.size}</legend>
                  <div className="flex flex-wrap gap-2">
                    {item.sizes.map((size) => (
                      <button
                        key={size.id}
                        type="button"
                        onClick={() => setSizeId(size.id)}
                        className={`min-h-12 rounded-full px-4 ${sizeId === size.id ? "bg-[#d4af7a] text-[#1a1208]" : "border border-white/15"}`}
                      >
                        {size.label[lang]}
                        {size.priceDelta ? ` +${money(size.priceDelta)}` : ""}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {item.extras && (
                <fieldset>
                  <legend className="mb-2 text-sm uppercase tracking-[0.18em] text-[#d4af7a]">{ui.extras}</legend>
                  <div className="flex flex-wrap gap-2">
                    {item.extras.map((extra) => {
                      const on = extras.includes(extra.id);
                      return (
                        <button
                          key={extra.id}
                          type="button"
                          onClick={() => setExtras((current) => (on ? current.filter((id) => id !== extra.id) : [...current, extra.id]))}
                          className={`min-h-12 rounded-full px-4 ${on ? "bg-[#d4af7a] text-[#1a1208]" : "border border-white/15"}`}
                        >
                          {extra.label[lang]} +{money(extra.price ?? 0)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <label className="block">
                <span className="mb-2 block text-sm uppercase tracking-[0.18em] text-[#d4af7a]">{ui.note}</span>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={ui.notePlaceholder}
                  rows={2}
                  className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button type="button" className="h-12 w-12 rounded-full border border-white/15 text-xl" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>
                    −
                  </button>
                  <span className="min-w-8 text-center text-xl">{quantity}</span>
                  <button type="button" className="h-12 w-12 rounded-full border border-white/15 text-xl" onClick={() => setQuantity((value) => Math.min(12, value + 1))}>
                    +
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onAdd(item.id, quantity, sizeId, extras, note.trim())}
                  className="min-h-14 rounded-full bg-[#d4af7a] px-6 font-semibold text-[#1a1208]"
                >
                  {ui.add} · {money(price)}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
