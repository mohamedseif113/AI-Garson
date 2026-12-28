export type Lang = "tr" | "en";

export type Category = string;

export type VoiceState = "idle" | "standby" | "listening" | "thinking" | "speaking";

export type OrderStatus = "pending" | "preparing" | "ready" | "served";

export type PaymentMethod = "cash" | "card";

export type PaymentStatus = "unpaid" | "cash_pending" | "card_pending" | "paid";

export type Localized = { tr: string; en: string };

export type MenuChoice = {
  id: string;
  label: Localized;
  priceDelta?: number;
  price?: number;
};

export type MenuCategory = {
  id: string;
  name: Localized;
  sortOrder?: number;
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
  todaysSpecial?: boolean;
  pairingId?: string;
  aliases: string[];
  sizes?: MenuChoice[];
  extras?: MenuChoice[];
};

export type MenuData = {
  categories: MenuCategory[];
  items: MenuItem[];
  source: "supabase" | "fallback";
  warning?: string;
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
  paymentMethod?: PaymentMethod | null;
  paymentStatus?: PaymentStatus;
  paymentChannel?: string | null;
  billRequestedAt?: string | null;
};

export type ChatTurn = {
  id: string;
  role: "guest" | "garson";
  text: string;
};
