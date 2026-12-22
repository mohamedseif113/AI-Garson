import { money } from "./format";
import { CAFE, FALLBACK_CATEGORIES, FALLBACK_MENU } from "./menu";
import type { MenuCategory, MenuItem } from "./types";

export function menuKnowledge(data?: { categories: MenuCategory[]; items: MenuItem[] }) {
  const categories = data?.categories ?? FALLBACK_CATEGORIES;
  const items = data?.items ?? FALLBACK_MENU;
  const catMap = new Map(categories.map((c) => [c.id, `${c.id} (${c.name.tr} / ${c.name.en})`]));

  const dishes = items
    .map((item) => {
      const sizes =
        item.sizes
          ?.map((choice) => `${choice.id} (${choice.label.en}${choice.priceDelta ? ` +${money(choice.priceDelta)}` : ""})`)
          .join(", ") ?? item.portion;
      const extras = item.extras
        ?.map((choice) => `${choice.id} (${choice.label.en} +${money(choice.price ?? 0)})`)
        .join(", ");
      const pair = item.pairingId ? items.find((dish) => dish.id === item.pairingId) : undefined;
      return [
        `${item.id} [category: ${item.category}]: ${item.name.tr} / ${item.name.en}`,
        `price ${money(item.price)}, portion ${item.portion}, sizeIds: [${sizes}]`,
        item.description.tr || item.description.en ? `what it is: ${item.description.tr} / ${item.description.en}` : "",
        extras ? `extraIds: [${extras}]` : "",
        pair ? `pairing_id: ${pair.id} (${pair.name.tr} / ${pair.name.en})` : "",
        item.todaysSpecial ? "TODAY'S SPECIAL" : "",
        item.featured ? "house favorite" : "",
      ]
        .filter(Boolean)
        .join(". ");
    })
    .join("\n");

  return [
    `${CAFE.name} ${CAFE.line}. ${CAFE.address}.`,
    `Open daily ${CAFE.hours}. Delivery line ${CAFE.phone}. ${CAFE.saturday}`,
    `Site ${CAFE.website}. Instagram ${CAFE.instagram}.`,
    "There is no separate discount list. The house favorites are the dishes marked house favorite. Do not invent offers, prices, or dishes.",
    `Categories: ${[...catMap.values()].join(", ")}`,
    "Menu:",
    dishes,
  ].join("\n");
}
