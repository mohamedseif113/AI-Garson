"use client";

import { MenuCard } from "@/components/MenuCard";
import { copy } from "@/lib/i18n";
import { FALLBACK_CATEGORIES, FALLBACK_MENU } from "@/lib/menu";
import type { Category, Lang, MenuCategory, MenuItem } from "@/lib/types";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

export function MenuSheet({
  open,
  lang,
  category,
  categories = FALLBACK_CATEGORIES,
  items: allItems = FALLBACK_MENU,
  onCategory,
  onOpen,
  onClose,
}: {
  open: boolean;
  lang: Lang;
  category: Category | "all";
  categories?: MenuCategory[];
  items?: MenuItem[];
  onCategory: (category: Category | "all") => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const ui = copy[lang];
  const [scrolledCat, setScrolledCat] = useState<string | null>(null);
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const activeChip = category === "all" ? scrolledCat ?? "all" : category;

  useEffect(() => {
    if (!open) return;
    const el = chipRefs.current[activeChip];
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [activeChip, open]);

  const sections = categories
    .map((cat) => ({
      cat,
      items: allItems.filter((item) => item.category === cat.id),
    }))
    .filter((section) => section.items.length > 0);

  const filteredItems =
    category === "all" ? allItems : allItems.filter((item) => item.category === category);

  const handleChipClick = (id: string) => {
    if (id === "all") {
      setScrolledCat(null);
      onCategory("all");
      return;
    }
    if (category === "all") {
      const target = sectionRefs.current[id];
      if (scrolledCat === id || !target) {
        setScrolledCat(null);
        onCategory(id);
        return;
      }
      setScrolledCat(id);
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    onCategory(id);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-40 flex flex-col bg-[#07090f]/95 backdrop-blur-md pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
        >
          <header className="shrink-0 border-b border-white/10 bg-[#07090f]/95 px-4 pt-4 pb-3 md:px-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl text-[#f8f1e5] md:text-3xl">{ui.menu}</h2>
              <button
                type="button"
                onClick={onClose}
                className="min-h-12 rounded-full border border-[#d4af7a]/40 px-5 text-sm font-medium text-[#f3f6fb]"
              >
                {ui.close}
              </button>
            </div>
            <div className="mt-3 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Chip
                refCb={(el) => {
                  chipRefs.current.all = el;
                }}
                active={activeChip === "all"}
                onClick={() => handleChipClick("all")}
                label={lang === "tr" ? "Tümü" : "All"}
              />
              {categories.map((cat) => (
                <Chip
                  key={cat.id}
                  refCb={(el) => {
                    chipRefs.current[cat.id] = el;
                  }}
                  active={activeChip === cat.id}
                  onClick={() => handleChipClick(cat.id)}
                  label={cat.name[lang]}
                />
              ))}
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 md:px-6">
            {category === "all" ? (
              <div className="space-y-6 pt-2">
                {sections.map(({ cat, items }) => (
                  <section
                    key={cat.id}
                    ref={(el) => {
                      sectionRefs.current[cat.id] = el;
                    }}
                    className="scroll-mt-2"
                  >
                    <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-baseline justify-between border-b border-white/10 bg-[#07090f]/95 px-4 py-2.5 backdrop-blur-sm md:-mx-6 md:px-6">
                      <h3 className="font-display text-lg font-semibold text-[#f8f1e5] md:text-xl">
                        {cat.name[lang]}
                      </h3>
                      <span className="text-xs font-medium text-[#d4af7a]">{items.length}</span>
                    </div>
                    <div className="grid grid-cols-1 items-start gap-3 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {items.map((item) => (
                        <MenuCard key={item.id} item={item} lang={lang} onOpen={onOpen} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 items-start gap-3 pt-4 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {filteredItems.map((item) => (
                  <MenuCard key={item.id} item={item} lang={lang} onOpen={onOpen} />
                ))}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Chip({
  active,
  label,
  onClick,
  refCb,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  refCb?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      ref={refCb}
      type="button"
      onClick={onClick}
      className={`min-h-10 shrink-0 snap-center rounded-full px-4 text-sm transition-colors ${
        active
          ? "bg-[#d4af7a] font-semibold text-[#1a1208]"
          : "border border-white/15 text-[#f3f6fb]/90 hover:border-[#d4af7a]/40"
      }`}
    >
      {label}
    </button>
  );
}
