export type Lang = "tr" | "en";

export type Category = "soups" | "rice" | "burgers" | "gozleme" | "pasta" | "drinks";

export type VoiceState = "idle" | "standby" | "listening" | "thinking" | "speaking";

export type OrderStatus = "pending" | "preparing" | "ready" | "served";

export type Localized = { tr: string; en: string };

export type MenuChoice = {
  id: string;
  label: Localized;
  priceDelta?: number;
  price?: number;
};

export type MenuItem = {
  id: string;
  category: Category;
  name: Localized;
  description: Localized;
  price: number;
  portion: string;
  image: string;
  imagePosition?: string;
  featured?: boolean;
  aliases: string[];
  sizes?: MenuChoice[];
  extras?: MenuChoice[];
};

export type CartLine = {
  lineId: string;
  itemId: string;
  name: Localized;
  image: string;
  unitPrice: number;
  quantity: number;
  sizeId?: string;
  sizeLabel?: Localized;
  extraIds: string[];
  extraLabels: Localized[];
  note: string;
};

export type Order = {
  id: string;
  table: number;
  createdAt: string;
  status: OrderStatus;
  lines: CartLine[];
  total: number;
  note: string;
  lang: Lang;
};

export type ChatTurn = {
  id: string;
  role: "guest" | "garson";
  text: string;
};
