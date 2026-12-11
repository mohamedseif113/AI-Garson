"use client";

import { money } from "@/lib/format";
import { categories, categoryLabel, copy } from "@/lib/i18n";
import { MENU } from "@/lib/menu";
import type { Category, Lang } from "@/lib/types";
import { AnimatePresence, motion } from "framer-motion";

export function MenuSheet({
  open,
  lang,
  category,
  onCategory,
  onOpen,
  onClose,
}: {
  open: boolean;
  lang: Lang;
  category: Category | "all";
  onCategory: (category: Category | "all") => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const ui = copy[lang];
  const items = MENU.filter((item) => category === "all" || item.category === category);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-40 flex flex-col bg-[#07090f]/95 backdrop-blur-md"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
        >
          <div className="flex items-center justify-between px-5 pb-3 pt-5">
            <h2 className="font-display text-3xl text-[#f8f1e5]">{ui.menu}</h2>
            <button type="button" onClick={onClose} className="rounded-full border border-[#d4af7a]/40 px-4 py-2 text-sm">
              {ui.close}
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto px-5 pb-4">
            <Chip active={category === "all"} onClick={() => onCategory("all")} label={lang === "tr" ? "Tümü" : "All"} />
            {categories.map((item) => (
              <Chip key={item} active={category === item} onClick={() => onCategory(item)} label={categoryLabel[item][lang]} />
            ))}
          </div>
          <div className="grid flex-1 grid-cols-2 gap-3 overflow-y-auto px-5 pb-8 md:grid-cols-3 xl:grid-cols-4">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpen(item.id)}
                className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] text-left"
              >
                <img
                  src={item.image}
                  alt={item.name[lang]}
                  className="block h-32 w-full bg-[#2a2a2a] object-cover"
                  style={{ objectPosition: item.imagePosition ?? "center" }}
                />
                <span className="block px-3 py-3">
                  <span className="block font-display text-lg text-[#f8f1e5]">{item.name[lang]}</span>
                  <span className="mt-1 block text-sm text-[#c7cfe0]">{item.description[lang]}</span>
                  <span className="mt-2 block font-semibold text-[#d4af7a]">{money(item.price)}</span>
                </span>
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-4 py-2 text-sm ${active ? "bg-[#d4af7a] text-[#1a1208]" : "border border-white/15 text-[#f3f6fb]"}`}
    >
      {label}
    </button>
  );
}
