import { FALLBACK_CATEGORIES, FALLBACK_MENU } from "./menu";
import type { Localized, MenuCategory, MenuChoice, MenuData, MenuItem } from "./types";

const CACHE_TTL_MS = 30_000;
let cached: { data: MenuData; expiresAt: number } | null = null;

export function clearMenuCache() {
  cached = null;
}

type RawCategory = Record<string, unknown>;
type RawItem = Record<string, unknown>;

function toLocalized(row: Record<string, unknown>, base: string, fallback = ""): Localized {
  const obj = row[base];
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const rec = obj as Record<string, unknown>;
    const tr = typeof rec.tr === "string" ? rec.tr : fallback;
    const en = typeof rec.en === "string" ? rec.en : tr;
    return { tr, en };
  }
  const tr = typeof row[`${base}_tr`] === "string" ? (row[`${base}_tr`] as string) : typeof row[base] === "string" ? (row[base] as string) : fallback;
  const en = typeof row[`${base}_en`] === "string" ? (row[`${base}_en`] as string) : tr;
  return { tr, en };
}

function toChoices(raw: unknown): MenuChoice[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const mapped: MenuChoice[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id : "";
    if (!id) continue;
    const label = toLocalized(rec, "label", id);
    const priceDelta = rec.priceDelta != null ? Number(rec.priceDelta) : rec.price_delta != null ? Number(rec.price_delta) : undefined;
    const price = rec.price != null ? Number(rec.price) : undefined;
    mapped.push({
      id,
      label,
      ...(Number.isFinite(priceDelta) ? { priceDelta } : {}),
      ...(Number.isFinite(price) ? { price } : {}),
    });
  }
  return mapped.length ? mapped : undefined;
}

function mapCategory(row: RawCategory): MenuCategory | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) return null;
  return {
    id,
    name: toLocalized(row, "name", id),
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? 0) || 0,
  };
}

function mapItem(row: RawItem): MenuItem | null {
  const id = typeof row.id === "string" ? row.id : "";
  const category = typeof row.category_id === "string" ? row.category_id : typeof row.category === "string" ? row.category : "";
  if (!id || !category) return null;
  const pairingRaw = row.pairing_id ?? row.pairingId ?? row.pairing;
  return {
    id,
    category,
    name: toLocalized(row, "name", id),
    description: toLocalized(row, "description", ""),
    price: Number(row.price ?? 0) || 0,
    portion: typeof row.portion === "string" ? row.portion : "1 porsiyon",
    image: typeof row.image === "string" ? row.image.trim() : "",
    imagePosition:
      typeof row.image_position === "string"
        ? row.image_position
        : typeof row.imagePosition === "string"
          ? row.imagePosition
          : undefined,
    featured: Boolean(row.featured),
    todaysSpecial: Boolean(row.todays_special ?? row.todaysSpecial),
    pairingId: typeof pairingRaw === "string" && pairingRaw.trim() ? pairingRaw.trim() : undefined,
    aliases: Array.isArray(row.aliases) ? row.aliases.filter((a): a is string => typeof a === "string") : [],
    sizes: toChoices(row.sizes),
    extras: toChoices(row.extras),
  };
}

export async function getMenuFromDb(): Promise<MenuData> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    return {
      categories: FALLBACK_CATEGORIES,
      items: FALLBACK_MENU,
      source: "fallback",
      warning: "Supabase is not configured; using local fallback menu.",
    };
  }

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const [catRes, itemRes] = await Promise.all([
      fetch(`${url}/rest/v1/menu_categories?select=*&visible=eq.true&order=sort_order.asc`, {
        headers,
        cache: "no-store",
      }),
      fetch(`${url}/rest/v1/menu_items?select=*&available=eq.true&order=sort_order.asc`, {
        headers,
        cache: "no-store",
      }),
    ]);

    if (!catRes.ok || !itemRes.ok) {
      throw new Error(`Supabase menu query failed (${catRes.status}/${itemRes.status})`);
    }

    const rawCats = (await catRes.json()) as RawCategory[];
    const rawItems = (await itemRes.json()) as RawItem[];
    const categories = rawCats.map(mapCategory).filter((c): c is MenuCategory => Boolean(c));
    const visibleIds = new Set(categories.map((c) => c.id));
    const items = rawItems
      .map(mapItem)
      .filter((item): item is MenuItem => item !== null)
      .filter((item) => visibleIds.has(item.category));

    if (!categories.length || !items.length) {
      throw new Error("Supabase returned empty menu tables.");
    }

    const data: MenuData = { categories, items, source: "supabase" };
    cached = { data, expiresAt: now + CACHE_TTL_MS };
    return data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load menu from Supabase.";
    return {
      categories: FALLBACK_CATEGORIES,
      items: FALLBACK_MENU,
      source: "fallback",
      warning: `${msg} Showing fallback menu.`,
    };
  }
}
