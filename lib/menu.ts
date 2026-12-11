import type { MenuChoice, MenuItem } from "./types";

const portion: MenuChoice[] = [
  { id: "regular", label: { tr: "Porsiyon", en: "Regular" }, priceDelta: 0 },
  { id: "large", label: { tr: "Büyük", en: "Large" }, priceDelta: 40 },
];

const burgerExtras: MenuChoice[] = [
  { id: "cheese", label: { tr: "Ekstra cheddar", en: "Extra cheddar" }, price: 35 },
  { id: "fries", label: { tr: "Patates kızartması", en: "French fries" }, price: 0 },
];

export const CAFE = {
  name: "Konuma Gel",
  line: "Cafe & Brunch",
  address: "Albay Bekir Sami Cd. 47/3, Nalbantoğlu Çarşısı, Orhanbey, Bursa",
  hours: "09:00–02:00",
  phone: "0545 462",
  website: "www.konumagel.com",
  instagram: "@konumagelcafe",
  saturday: "Her cumartesi canlı müzik. Fix menü zorunlu değil.",
};

export const MENU: MenuItem[] = [
  {
    id: "daily-soup",
    category: "soups",
    featured: true,
    name: { tr: "Günün Sıcak Çorbası", en: "Daily Hot Soup" },
    description: {
      tr: "Her gün içi ısıtan ev usulü çorba, ekmek ve limon ile.",
      en: "The daily homemade soup, served with bread and lemon.",
    },
    price: 95,
    portion: "1 kase",
    image: "/menu/DfUJ3tHgGr1.jpg",
    imagePosition: "center 82%",
    aliases: ["gunun corbasi", "sicak corba", "corba", "soup", "daily soup"],
    extras: [{ id: "bread", label: { tr: "Ekstra ekmek", en: "Extra bread" }, price: 15 }],
  },
  {
    id: "butter-rice",
    category: "rice",
    featured: true,
    name: { tr: "Tereyağlı Pirinç Pilavı", en: "Butter Rice Pilaf" },
    description: {
      tr: "Tane tane, tereyağlı sıcak pirinç pilavı.",
      en: "Separate-grain rice pilaf finished with butter.",
    },
    price: 120,
    portion: "1 porsiyon",
    image: "/menu/DfRb8KEgHuE.jpg",
    imagePosition: "center 84%",
    aliases: ["tereyagli pilav", "pirinc pilavi", "sade pilav", "pilav", "rice", "butter rice", "pilaf"],
    sizes: portion,
  },
  {
    id: "chicken-rice",
    category: "rice",
    featured: true,
    name: { tr: "Tavuklu Pilav", en: "Chicken Rice" },
    description: {
      tr: "Dumanı üstünde tavuklu pilav.",
      en: "Steaming chicken on butter rice.",
    },
    price: 175,
    portion: "1 porsiyon",
    image: "/menu/DfPOJYVg-Hy.jpg",
    imagePosition: "center 96%",
    aliases: ["tavuklu pilav", "tavuk pilav", "chicken rice", "chicken pilaf"],
    sizes: portion,
  },
  {
    id: "konuma-burger",
    category: "burgers",
    featured: true,
    name: { tr: "Konuma Burger", en: "Konuma Burger" },
    description: {
      tr: "Cheddarlı burger, yanında patates kızartması.",
      en: "Cheddar burger with french fries.",
    },
    price: 260,
    portion: "180 g",
    image: "/menu/DfHJOpRAdLy.jpg",
    imagePosition: "58% 52%",
    aliases: ["konuma burger", "burger", "hamburger", "cheeseburger"],
    extras: burgerExtras,
  },
  {
    id: "gozleme",
    category: "gozleme",
    featured: true,
    name: { tr: "Sıcacık Gözleme", en: "Warm Gozleme" },
    description: {
      tr: "Geleneksel sac gözleme. Yanında demli çay iyi gider.",
      en: "Traditional griddled gozleme. It goes well with tea.",
    },
    price: 140,
    portion: "1 adet",
    image: "/menu/DfPN7p0AC4L.jpg",
    imagePosition: "center 70%",
    aliases: ["gozleme", "sac gozleme", "pancake", "flatbread"],
    extras: [
      { id: "cheese", label: { tr: "Peynirli", en: "With cheese" }, price: 25 },
      { id: "potato", label: { tr: "Patatesli", en: "With potato" }, price: 20 },
    ],
  },
  {
    id: "chicken-pasta",
    category: "pasta",
    featured: true,
    name: { tr: "Tavuklu Kremalı Makarna", en: "Creamy Chicken Pasta" },
    description: {
      tr: "Penne, kremalı sos, ızgara tavuk ve parmesan.",
      en: "Penne in cream sauce with grilled chicken and parmesan.",
    },
    price: 185,
    portion: "1 porsiyon",
    image: "/menu/DfHJZycgTex.jpg",
    imagePosition: "center 72%",
    aliases: ["tavuklu makarna", "kremali makarna", "makarna", "penne", "pasta"],
    sizes: portion,
  },
  {
    id: "coffee",
    category: "drinks",
    featured: true,
    name: { tr: "Sıcacık Kahve", en: "Cafe Coffee" },
    description: {
      tr: "Sohbetlik kahve. Filtre veya latte olarak söyleyebilirsiniz.",
      en: "A coffee for a long conversation. Ask for filter or latte.",
    },
    price: 85,
    portion: "1 fincan",
    image: "/menu/DfT8wSrAfFW.jpg",
    imagePosition: "center 72%",
    aliases: ["kahve", "coffee", "latte", "filtre kahve", "filter coffee"],
    sizes: [
      { id: "regular", label: { tr: "Fincan", en: "Cup" }, priceDelta: 0 },
      { id: "large", label: { tr: "Büyük", en: "Large" }, priceDelta: 25 },
    ],
  },
  {
    id: "tea",
    category: "drinks",
    featured: true,
    name: { tr: "Demli Çay", en: "Turkish Tea" },
    description: {
      tr: "İnce belli bardakta demli çay.",
      en: "Freshly brewed tea in a Turkish glass.",
    },
    price: 35,
    portion: "1 bardak",
    image: "/menu/DfPN7p0AC4L.jpg",
    imagePosition: "90% 88%",
    aliases: ["demli cay", "cay", "tea", "turkish tea"],
  },
];

export const FEATURED = MENU.filter((item) => item.featured);

export function getItem(id: string) {
  return MENU.find((item) => item.id === id);
}

export function unitPrice(item: MenuItem, sizeId?: string, extraIds: string[] = []) {
  const size = item.sizes?.find((choice) => choice.id === sizeId);
  const extras = item.extras?.filter((choice) => extraIds.includes(choice.id)) ?? [];
  return item.price + (size?.priceDelta ?? 0) + extras.reduce((sum, choice) => sum + (choice.price ?? 0), 0);
}
