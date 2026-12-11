import { money } from "./format";
import { categoryLabel } from "./i18n";
import { MENU } from "./menu";
import type { CartLine, Category, Lang, MenuItem } from "./types";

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

function orderedItems(text: string) {
  const hits: { item: MenuItem; index: number; length: number }[] = [];
  for (const item of MENU) {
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

function matchCategory(text: string): Category | undefined {
  return (Object.entries(CATEGORY_WORDS) as [Category, string[]][]).find(([, words]) =>
    words.some((word) => text.includes(word)),
  )?.[0];
}

function cartReply(lines: CartLine[], lang: Lang) {
  if (!lines.length) return say(lang, "Sepet boş. Ne hazırlayayım?", "The order is empty. What shall I prepare?");
  const parts = lines.map((line) => `${line.quantity} ${line.name[lang]}`);
  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  return say(lang, `Şu an ${parts.join(", ")}. Toplam ${money(total)}.`, `Right now, ${parts.join(", ")}. The total is ${money(total)}.`);
}

function addedReply(picks: { item: MenuItem; quantity: number }[], lang: Lang) {
  const parts = picks.map((pick) => `${pick.quantity} ${pick.item.name[lang]}`);
  return say(
    lang,
    `Ekledim: ${parts.join(", ")}. Başka bir şey ister misiniz?`,
    `I added ${parts.join(", ")}. Would you like anything else?`,
  );
}

export function interpret(raw: string, ctx: { lang: Lang; lines: CartLine[] }): WaiterResult {
  const spoken = detectLang(raw, ctx.lang);
  const text = fold(raw);
  const lang = spoken;
  const actions: WaiterAction[] = spoken === ctx.lang ? [] : [{ type: "setLang", lang: spoken }];
  if (!text) {
    return { reply: say(lang, "Sizi dinliyorum.", "I'm listening."), actions, highlightIds: [] };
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

  if (/(oner|tavsiye|recommend|suggest|ne yiyeyim|ne onerirsin)/.test(text)) {
    return {
      reply: say(
        lang,
        "Tavuklu pilav, Konuma Burger ve günün çorbasını öneririm. Hangisini alayım?",
        "I recommend the chicken rice, the Konuma Burger, and the daily soup. Which shall I add?",
      ),
      actions,
      highlightIds: ["chicken-rice", "konuma-burger", "daily-soup"],
    };
  }

  const question = /(nedir|nasil|what is|tell me|acikla)/.test(text);
  const remove = /(\bcikar\b|\bkaldir\b|\bsil\b|\bremove\b|\bwithout\b)/.test(text);
  const picks = orderedItems(text);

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
    return {
      reply: addedReply(picks, lang),
      actions: [...actions, ...picks.map((pick) => ({ type: "add" as const, itemId: pick.item.id, quantity: pick.quantity }))],
      highlightIds: picks.map((pick) => pick.item.id),
    };
  }

  const category = matchCategory(text);
  if (category || /(menu|yemekler|neler var|what do you have|show the menu)/.test(text)) {
    if (category) {
      const list = MENU.filter((item) => item.category === category).map((item) => item.name[lang]).join(", ");
      return {
        reply: say(lang, `${categoryLabel[category].tr}: ${list}.`, `${categoryLabel[category].en}: ${list}.`),
        actions: [...actions, { type: "openMenu", category }],
        highlightIds: MENU.filter((item) => item.category === category).map((item) => item.id),
      };
    }
    return {
      reply: say(
        lang,
        "Menümüz: sıcak çorba, tereyağlı pilav, tavuklu pilav, burger, gözleme, makarna, kahve ve çay.",
        "Our menu is hot soup, butter rice, chicken rice, burger, gozleme, pasta, coffee, and tea.",
      ),
      actions: [...actions, { type: "openMenu" }],
      highlightIds: [],
    };
  }

  if (/(merhaba|selam|hello|\bhi\b|hey|iyi aksamlar|good evening)/.test(text)) {
    return {
      reply: say(lang, "Hoş geldiniz. Türkçe veya İngilizce sipariş verebilirsiniz.", "Welcome. You can order in Turkish or English."),
      actions,
      highlightIds: [],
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

  return {
    reply: say(
      lang,
      "Bunu menümüzde bulamadım. Çorba, pilav, tavuklu pilav, burger, gözleme, makarna, kahve veya çay söyleyebilirsiniz.",
      "That is not on our menu. You can order soup, rice, chicken rice, a burger, gozleme, pasta, coffee, or tea.",
    ),
    actions,
    highlightIds: [],
  };
}
