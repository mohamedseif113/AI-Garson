"use client";

import { money } from "@/lib/format";
import type { Lang, MenuItem } from "@/lib/types";

export function MenuCard({
  item,
  lang,
  onOpen,
}: {
  item: MenuItem;
  lang: Lang;
  onOpen: (id: string) => void;
}) {
  const name = item.name[lang];
  const desc = item.description[lang]?.trim();
  const hasImage = Boolean(item.image);

  return (
    <article
      onClick={() => onOpen(item.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(item.id);
        }
      }}
      className={`h-auto shrink-0 cursor-pointer overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] text-left transition-colors hover:border-[#d4af7a]/45 ${
        hasImage ? "flex flex-row min-[400px]:flex-col" : "flex flex-col"
      }`}
    >
      {hasImage && (
        <div className="w-24 shrink-0 overflow-hidden bg-[#171a24] aspect-[4/3] min-[400px]:w-full">
          <img
            src={item.image}
            alt={name}
            loading="lazy"
            decoding="async"
            className="block h-full w-full object-cover"
            style={{ objectPosition: item.imagePosition ?? "center" }}
          />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        <h3 className="font-display line-clamp-2 text-[15px] font-semibold leading-snug text-[#f8f1e5]">
          {name}
        </h3>
        {desc && (
          <p className="line-clamp-2 text-xs leading-relaxed text-[#c7cfe0]/80">{desc}</p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <span className="text-sm font-semibold text-[#d4af7a]">{money(item.price)}</span>
          <button
            type="button"
            aria-label={`${name} +`}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(item.id);
            }}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#d4af7a]/45 bg-[#d4af7a]/15 text-xl font-medium text-[#d4af7a] transition-colors hover:bg-[#d4af7a] hover:text-[#1a1208]"
          >
            +
          </button>
        </div>
      </div>
    </article>
  );
}
