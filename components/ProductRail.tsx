"use client";

import { money } from "@/lib/format";
import type { Lang, MenuItem } from "@/lib/types";
import { useEffect, useRef } from "react";

export function ProductRail({
  items,
  lang,
  highlight,
  onOpen,
}: {
  items: MenuItem[];
  lang: Lang;
  highlight: string[];
  onOpen: (id: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = highlight[0];
    if (!id || !scroller.current) return;
    const card = scroller.current.querySelector<HTMLElement>(`[data-item="${id}"]`);
    card?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [highlight]);

  return (
    <div ref={scroller} className="product-scroller flex min-h-0 flex-1 items-center gap-3.5 overflow-x-auto px-4 pb-16 pt-2">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-item={item.id}
          onClick={() => onOpen(item.id)}
          className={`product-card flex h-[min(34vh,250px)] shrink-0 flex-col overflow-hidden rounded-2xl text-left ${highlight.includes(item.id) ? "pulse" : ""}`}
        >
          {item.image ? (
            <img
              src={item.image}
              alt={item.name[lang]}
              className="block h-[112px] w-full shrink-0 bg-[#2a2a2a] object-cover md:h-[132px]"
              style={{ objectPosition: item.imagePosition ?? "center" }}
            />
          ) : (
            <span className="flex h-[112px] w-full shrink-0 items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#1d2230,#0e1118)] px-3 text-center font-display text-sm text-[#d4af7a]/75 md:h-[132px]">
              {item.name[lang]}
            </span>
          )}
          <span className="flex min-h-0 flex-1 flex-col gap-1 px-3 py-2.5">
            <span className="font-display text-[15px] font-bold leading-tight text-[#f8f1e5]">{item.name[lang]}</span>
            <span className="text-[13.5px] font-bold tracking-wide text-[#d4af7a]">{money(item.price)}</span>
            <span className="text-[11px] font-medium tracking-wide text-[#f3f6fb]/60">{item.portion}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
