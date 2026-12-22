import { cleanText, isValidSlug, validatePrice } from "./adminAuth";

export type ValidatedChoice = {
  id: string;
  label: { tr: string; en: string };
  priceDelta?: number;
  price?: number;
};

export function validateChoices(raw: unknown, mode: "sizes" | "extras"): ValidatedChoice[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 30) return null;
  const out: ValidatedChoice[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") return null;
    const rec = row as Record<string, unknown>;
    const id = cleanText(rec.id, 60);
    if (!isValidSlug(id)) return null;
    const labelObj = (rec.label && typeof rec.label === "object" ? rec.label : {}) as Record<string, unknown>;
    const tr = cleanText(labelObj.tr, 80);
    const en = cleanText(labelObj.en, 80) || tr;
    if (!tr) return null;
    if (mode === "sizes") {
      const delta = rec.priceDelta == null ? 0 : validatePrice(rec.priceDelta);
      if (delta === null) return null;
      out.push({ id, label: { tr, en }, priceDelta: delta });
    } else {
      const price = rec.price == null ? 0 : validatePrice(rec.price);
      if (price === null) return null;
      out.push({ id, label: { tr, en }, price });
    }
  }
  return out;
}

export function validateAliases(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",").map((s) => s.trim())
      : null;
  if (!arr || arr.length > 40) return null;
  return arr
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim().slice(0, 80))
    .filter(Boolean);
}

export async function clearOtherTodaysSpecial(sb: { url: string; key: string }, keepId?: string) {
  const filter = keepId ? `id=neq.${encodeURIComponent(keepId)}&todays_special=eq.true` : "todays_special=eq.true";
  await fetch(`${sb.url}/rest/v1/menu_items?${filter}`, {
    method: "PATCH",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ todays_special: false }),
  });
}
