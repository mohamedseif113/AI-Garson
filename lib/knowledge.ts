import { money } from "./format";
import { CAFE, MENU } from "./menu";

const PAIRINGS: Record<string, string> = {
  "daily-soup": "tea",
  "butter-rice": "chicken-rice",
  "chicken-rice": "tea",
  "konuma-burger": "tea",
  gozleme: "tea",
  "chicken-pasta": "tea",
  coffee: "gozleme",
  tea: "gozleme",
};

export function menuKnowledge() {
  const dishes = MENU.map((item) => {
    const sizes =
      item.sizes?.map((choice) => `${choice.id} (${choice.label.en}${choice.priceDelta ? ` +${money(choice.priceDelta)}` : ""})`).join(", ") ??
      item.portion;
    const extras = item.extras
      ?.map((choice) => `${choice.id} (${choice.label.en} +${money(choice.price ?? 0)})`)
      .join(", ");
    const pair = PAIRINGS[item.id];
    const pairName = MENU.find((dish) => dish.id === pair)?.name.en;
    return [
      `${item.id}: ${item.name.tr} / ${item.name.en}`,
      `price ${money(item.price)}, portion ${item.portion}, sizeIds: [${sizes}]`,
      `what it is: ${item.description.tr} / ${item.description.en}`,
      extras ? `extraIds: [${extras}]` : "",
      pairName ? `goes with: ${pairName}` : "",
      item.featured ? "house favorite" : "",
    ]
      .filter(Boolean)
      .join(". ");
  }).join("\n");

  return [
    `${CAFE.name} ${CAFE.line}. ${CAFE.address}.`,
    `Open daily ${CAFE.hours}. Delivery line ${CAFE.phone}. ${CAFE.saturday}`,
    `Site ${CAFE.website}. Instagram ${CAFE.instagram}.`,
    "There is no separate discount list. The house favorites are the dishes marked house favorite. Do not invent offers, prices, or dishes.",
    "Menu:",
    dishes,
  ].join("\n");
}
