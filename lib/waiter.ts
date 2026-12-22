import { money } from "./format";
import { getCategoryLabel } from "./i18n";
import { FALLBACK_CATEGORIES, FALLBACK_MENU, getItem } from "./menu";
import type { CartLine, Category, Lang, MenuCategory, MenuItem } from "./types";

export type WaiterAction =
  | { type: "add"; itemId: string; quantity: number }
  | { type: "remove"; itemId: string }
  | { type: "openMenu"; category?: Category }
  | { type: "openCart" }
  | { type: "openReview" }
  | { type: "setLang"; lang: Lang }
  | { type: "clearCart" };

export type WaiterResult = {
  reply: string;
  actions: WaiterAction[];
  highlightIds: string[];
  offerIds?: string[];
};

const QUANTITY: Record<string, number> = {
  bir: 1,
  one: 1,
  a: 1,
  iki: 2,
  two: 2,
  uc: 3,
  three: 3,
  dort: 4,
  four: 4,
  bes: 5,
  five: 5,
};

const CATEGORY_WORDS: Record<Category, string[]> = {
  soups: ["corbalar", "soups"],
  rice: ["pilavlar", "rice dishes"],
  burgers: ["burgerler", "burgers"],
  gozleme: ["gozlemeler"],
  pasta: ["makarnalar", "pastas"],
  drinks: ["icecekler", "kahveler", "drinks"],
};

export function fold(input: string) {
  return input
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function say(lang: Lang, tr: string, en: string) {
  return lang === "tr" ? tr : en;
}

export function detectLang(raw: string, fallback: Lang): Lang {
  const text = fold(raw);
  const english = text.match(/\b(the|and|with|please|coffee|burger|rice|soup|tea|pasta|fries|want|like|order|menu|chicken)\b/g)?.length ?? 0;
  const turkish = text.match(/\b(bir|ve|ile|lutfen|kahve|pilav|corba|cay|makarna|gozleme|istiyorum|siparis|tavuk|menu)\b/g)?.length ?? 0;
  if (english > turkish) return "en";
  if (turkish > english) return "tr";
  return fallback;
}

function quantityFrom(text: string) {
  const digit = text.match(/\b(\d{1,2})\b/);
  if (digit) return Math.min(12, Math.max(1, Number(digit[1])));
  for (const [word, amount] of Object.entries(QUANTITY)) {
    if (new RegExp(`\\b${word}\\b`).test(text)) return amount;
  }
  return 1;
}

function aliases(item: MenuItem) {
  return [item.name.tr, item.name.en, ...item.aliases].map(fold).filter((name) => name.length > 2);
}

function orderedItems(text: string, items: MenuItem[]) {
  const hits: { item: MenuItem; index: number; length: number }[] = [];
  for (const item of items) {
    for (const name of aliases(item)) {
      const index = text.indexOf(name);
      if (index >= 0) hits.push({ item, index, length: name.length });
    }
  }
  hits.sort((a, b) => b.length - a.length || a.index - b.index);
  const taken: { item: MenuItem; start: number; end: number }[] = [];
  for (const hit of hits) {
    const end = hit.index + hit.length;
    const overlaps = taken.some((span) => hit.index < span.end && end > span.start);
    const duplicate = taken.some((span) => span.item.id === hit.item.id);
    if (overlaps || duplicate) continue;
    taken.push({ item: hit.item, start: hit.index, end });
  }
  return taken
    .sort((a, b) => a.start - b.start)
    .map((hit) => ({ item: hit.item, quantity: quantityFrom(text.slice(Math.max(0, hit.start - 16), hit.start)) }));
}

function matchCategory(text: string, categories: MenuCategory[]): Category | undefined {
  for (const cat of categories) {
    if (text.includes(fold(cat.name.tr)) || text.includes(fold(cat.name.en)) || text.includes(fold(cat.id))) {
      return cat.id;
    }
  }
  return (Object.entries(CATEGORY_WORDS) as [string, string[]][]).find(([, words]) =>
    words.some((word) => text.includes(word)),
  )?.[0];
}

function cartReply(lines: CartLine[], lang: Lang) {
  if (!lines.length) return say(lang, "Sepet boş. Ne hazırlayayım?", "The order is empty. What shall I prepare?");
  const parts = lines.map((line) => `${line.quantity} ${line.name[lang]}`);
  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  return say(lang, `Şu an ${parts.join(", ")}. Toplam ${money(total)}.`, `Right now, ${parts.join(", ")}. The total is ${money(total)}.`);
}

function housePicks(lines: CartLine[], items: MenuItem[]) {
  const featured = items.filter((item) => item.featured);
  const pool = (featured.length ? featured : items).map((i) => i.id);
  const inCart = new Set(lines.map((line) => line.itemId));
  const fresh = pool.filter((id) => !inCart.has(id));
  return (fresh.length ? fresh : pool).slice(0, 2);
}

function pitch(lang: Lang, lines: CartLine[], items: MenuItem[]) {
  const ids = housePicks(lines, items);
  const picked = ids.map((id) => getItem(id, items)).filter((item) => item != null);
  if (!picked.length) return { ids: [] as string[], text: say(lang, "Ne hazırlayayım?", "What shall I prepare?") };
  if (picked.length === 1) {
    const item = picked[0];
    return {
      ids,
      text: say(
        lang,
        `${item.name.tr} önereyim. ${item.description.tr} Fiyatı ${money(item.price)}. Alayım mı?`,
        `I would suggest the ${item.name.en}. ${item.description.en} It is ${money(item.price)}. Shall I add it?`,
      ),
    };
  }
  const [first, second] = picked;
  return {
    ids,
    text: say(
      lang,
      `${first.name.tr} bugün çok iyi gidiyor. ${first.description.tr} Yanına ${second.name.tr} da durur. Hangisini ayırayım?`,
      `The ${first.name.en} is the one I would put down. ${first.description.en} The ${second.name.en} sits well beside it. Which shall I add?`,
    ),
  };
}

function addedReply(picks: { item: MenuItem; quantity: number }[], lang: Lang, lines: CartLine[], items: MenuItem[]) {
  const parts = picks.map((pick) => `${pick.quantity} ${pick.item.name[lang]}`);
  const pairId = picks.length === 1 ? picks[0].item.pairingId : undefined;
  const pair =
    pairId && !lines.some((line) => line.itemId === pairId) && !picks.some((pick) => pick.item.id === pairId)
      ? getItem(pairId, items)
      : undefined;
  if (!pair) {
    return {
      reply: say(lang, `Ekledim: ${parts.join(", ")}. Başka bir şey ister misiniz?`, `I added ${parts.join(", ")}. Would you like anything else?`),
      offerIds: [] as string[],
    };
  }
  return {
    reply: say(
      lang,
      `Ekledim: ${parts.join(", ")}. Yanına ${pair.name.tr} da iyi gider, ${pair.description.tr} Koyayım mı?`,
      `I added ${parts.join(", ")}. The ${pair.name.en} goes with it. ${pair.description.en} Shall I add one?`,
    ),
    offerIds: [pair.id],
  };
}

export function interpret(
  raw: string,
  ctx: { lang: Lang; lines: CartLine[]; offerIds?: string[]; items?: MenuItem[]; categories?: MenuCategory[] },
): WaiterResult {
  const items = ctx.items ?? FALLBACK_MENU;
  const categories = ctx.categories ?? FALLBACK_CATEGORIES;
  const spoken = detectLang(raw, ctx.lang);
  const text = fold(raw);
  const lang = spoken;
  const actions: WaiterAction[] = spoken === ctx.lang ? [] : [{ type: "setLang", lang: spoken }];
  if (!text || /^(garson|garsonum|waiter|hey)$/.test(text)) {
    const idea = pitch(lang, ctx.lines, items);
    return {
      reply: say(lang, `Buyurun, buradayım. ${idea.text}`, `Yes, I am here. ${idea.text}`),
      actions,
      highlightIds: idea.ids,
      offerIds: idea.ids,
    };
  }

  const offered = (ctx.offerIds ?? []).map((id) => getItem(id, items)).filter((item) => item != null);
  if (offered.length && /^(evet|olur|olsun|koy|koyun|tamam|aynen|yes|yeah|sure|please|add it)( lutfen| please)?$/.test(text)) {
    const both = /(ikis|both|hepsi|all of them)/.test(text);
    const picks = (both ? offered : offered.slice(0, 1)).filter((item) => !ctx.lines.some((line) => line.itemId === item.id));
    if (picks.length) {
      const added = addedReply(picks.map((item) => ({ item, quantity: 1 })), lang, ctx.lines, items);
      return {
        reply: added.reply,
        actions: [...actions, ...picks.map((item) => ({ type: "add" as const, itemId: item.id, quantity: 1 }))],
        highlightIds: picks.map((item) => item.id),
        offerIds: added.offerIds,
      };
    }
  }

  if (/(sepeti temizle|her seyi sil|clear the cart|cancel the order|siparisi iptal)/.test(text)) {
    return { reply: say(lang, "Sepeti temizledim.", "I cleared the order."), actions: [...actions, { type: "clearCart" }], highlightIds: [] };
  }

  if (/(onayla|onayliyorum|siparisi gonder|confirm the order|place the order|send the order)/.test(text)) {
    if (!ctx.lines.length) {
      return { reply: say(lang, "Henüz bir şey seçmediniz. Ne alırsınız?", "You have not chosen anything yet. What would you like?"), actions, highlightIds: [] };
    }
    return {
      reply: say(lang, "Sipariş hazır. Göndermeden önce onay düğmesine dokunun.", "The order is ready. Please tap confirm before I send it."),
      actions: [...actions, { type: "openReview" }],
      highlightIds: [],
    };
  }

  if (/(sepet|hesap|ne siparis|my order|\bcart\b|toplam|the total)/.test(text)) {
    return { reply: cartReply(ctx.lines, lang), actions: [...actions, { type: "openCart" }], highlightIds: [] };
  }

  if (/(oner|tavsiye|recommend|suggest|ne yiyeyim|ne onerirsin|aciktim|karnim|karar ver|hungry|surprise me|bir sey)/.test(text) && orderedItems(text, items).length === 0) {
    const idea = pitch(lang, ctx.lines, items);
    return { reply: idea.text, actions, highlightIds: idea.ids, offerIds: idea.ids };
  }

  const question = /(nedir|nasil|what is|tell me|acikla)/.test(text);
  const remove = /(\bcikar\b|\bkaldir\b|\bsil\b|\bremove\b|\bwithout\b)/.test(text);
  const picks = orderedItems(text, items);

  if (remove && picks.length === 1) {
    const item = picks[0].item;
    if (!ctx.lines.some((line) => line.itemId === item.id)) {
      return { reply: say(lang, "Bu şu an sepette yok.", "That is not on the order right now."), actions, highlightIds: [item.id] };
    }
    return {
      reply: say(lang, `${item.name.tr} çıkarıldı.`, `I removed the ${item.name.en}.`),
      actions: [...actions, { type: "remove", itemId: item.id }],
      highlightIds: [item.id],
    };
  }

  if (question && picks.length === 1) {
    const item = picks[0].item;
    return {
      reply: say(lang, `${item.name.tr}: ${item.description.tr} Fiyatı ${money(item.price)}.`, `${item.name.en}: ${item.description.en} It is ${money(item.price)}.`),
      actions,
      highlightIds: [item.id],
    };
  }

  if (picks.length > 0 && !question) {
    const added = addedReply(picks, lang, ctx.lines, items);
    return {
      reply: added.reply,
      actions: [...actions, ...picks.map((pick) => ({ type: "add" as const, itemId: pick.item.id, quantity: pick.quantity }))],
      highlightIds: [...picks.map((pick) => pick.item.id), ...added.offerIds],
      offerIds: added.offerIds,
    };
  }

  const category = matchCategory(text, categories);
  if (category || /(menu|yemekler|neler var|what do you have|show the menu)/.test(text)) {
    if (category) {
      const list = items.filter((item) => item.category === category).map((item) => item.name[lang]).join(", ");
      return {
        reply: say(lang, `${getCategoryLabel(category, lang, categories)}: ${list}.`, `${getCategoryLabel(category, lang, categories)}: ${list}.`),
        actions: [...actions, { type: "openMenu", category }],
        highlightIds: items.filter((item) => item.category === category).map((item) => item.id),
      };
    }
    const idea = pitch(lang, ctx.lines, items);
    return {
      reply: say(
        lang,
        `Menümüzde 12 kategori var. ${idea.text}`,
        `We have 12 categories on the menu. ${idea.text}`,
      ),
      actions: [...actions, { type: "openMenu" }],
      highlightIds: idea.ids,
      offerIds: idea.ids,
    };
  }

  if (/(merhaba|selam|hello|\bhi\b|hey|iyi aksamlar|good evening)/.test(text)) {
    const idea = pitch(lang, ctx.lines, items);
    return {
      reply: say(lang, `Hoş geldiniz. ${idea.text}`, `Welcome. ${idea.text}`),
      actions,
      highlightIds: idea.ids,
      offerIds: idea.ids,
    };
  }

  if (/(tesekkur|sag ol|thank)/.test(text)) {
    return { reply: say(lang, "Rica ederim. Başka bir şey ister misiniz?", "You are welcome. Anything else?"), actions, highlightIds: [] };
  }

  if (/(adres|nerede|where are you|saat|kac|phone|telefon|paket)/.test(text)) {
    return {
      reply: say(
        lang,
        "Nalbantoğlu Çarşısı, Albay Bekir Sami Caddesi 47/3, Bursa. Her gün 09:00–02:00. Paket servis 0545 462.",
        "We are at Nalbantoğlu Bazaar, 47/3 Albay Bekir Sami Street, Bursa. Open daily 09:00 to 02:00. Delivery line 0545 462.",
      ),
      actions,
      highlightIds: [],
    };
  }

  const idea = pitch(lang, ctx.lines, items);
  return {
    reply: say(
      lang,
      `Bunu tam çıkaramadım. ${idea.text}`,
      `I did not quite catch a dish in that. ${idea.text}`,
    ),
    actions,
    highlightIds: idea.ids,
    offerIds: idea.ids,
  };
}
