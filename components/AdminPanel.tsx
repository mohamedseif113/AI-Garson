"use client";

import { useEffect, useMemo, useState } from "react";

type ChoiceRow = {
  id: string;
  label: { tr: string; en: string };
  priceDelta?: number;
  price?: number;
};

type AdminCategory = {
  id: string;
  name_tr: string;
  name_en: string;
  sort_order: number;
  visible: boolean;
};

type AdminItem = {
  id: string;
  category_id: string;
  name_tr: string;
  name_en: string;
  description_tr: string;
  description_en: string;
  price: number;
  portion: string;
  image: string;
  image_position: string;
  featured: boolean;
  available: boolean;
  todays_special: boolean;
  pairing_id: string | null;
  aliases: string[];
  sizes: ChoiceRow[];
  extras: ChoiceRow[];
  sort_order: number;
};

type AuditRow = { id: number; summary: string; created_at: string };

function toSlug(s: string) {
  return s
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 75);
}

async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const longSide = Math.max(bitmap.width, bitmap.height);
  const scale = longSide > 1000 ? 1000 / longSide : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Compression failed"))),
      "image/jpeg",
      0.82,
    );
  });
}

export function AdminPanel() {
  const [auth, setAuth] = useState<"checking" | "login" | "ready">("checking");
  const [misconfigured, setMisconfigured] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);

  const [tab, setTab] = useState<"items" | "prices" | "categories" | "audit">("items");
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [items, setItems] = useState<AdminItem[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const [editing, setEditing] = useState<AdminItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [aliasesText, setAliasesText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [newCat, setNewCat] = useState({ id: "", name_tr: "", name_en: "" });

  const notify = (ok: boolean, text: string) => {
    setToast({ ok, text });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 4000);
  };

  const loadMenu = async () => {
    const res = await fetch("/api/admin/menu", { cache: "no-store" });
    if (res.status === 401) {
      setAuth("login");
      return;
    }
    const data = (await res.json()) as {
      categories?: AdminCategory[];
      items?: AdminItem[];
      audit?: AuditRow[];
      error?: string;
    };
    if (!res.ok) {
      notify(false, data.error || "Menü yüklenemedi.");
      return;
    }
    setCategories(data.categories ?? []);
    setItems(data.items ?? []);
    setAudit(data.audit ?? []);
    setPriceDrafts({});
  };

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { authenticated?: boolean; misconfigured?: string };
      if (data.misconfigured) {
        setMisconfigured(data.misconfigured);
        setAuth("login");
        return;
      }
      if (data.authenticated) {
        setAuth("ready");
        await loadMenu();
      } else {
        setAuth("login");
      }
    })();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setLoginErr(data.error || "Giriş başarısız.");
      return;
    }
    setPin("");
    setAuth("ready");
    await loadMenu();
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuth("login");
  };

  const openEdit = (item: AdminItem) => {
    setIsNew(false);
    setEditing({
      ...item,
      sizes: Array.isArray(item.sizes) ? item.sizes : [],
      extras: Array.isArray(item.extras) ? item.extras : [],
      aliases: Array.isArray(item.aliases) ? item.aliases : [],
    });
    setAliasesText((item.aliases ?? []).join(", "));
  };

  const openNew = () => {
    setIsNew(true);
    setEditing({
      id: "",
      category_id: categories[0]?.id || "yemekler",
      name_tr: "",
      name_en: "",
      description_tr: "",
      description_en: "",
      price: 0,
      portion: "1 porsiyon",
      image: "",
      image_position: "",
      featured: false,
      available: true,
      todays_special: false,
      pairing_id: null,
      aliases: [],
      sizes: [],
      extras: [],
      sort_order: items.length + 1,
    });
    setAliasesText("");
  };

  const toggleAvailable = async (item: AdminItem) => {
    const next = !item.available;
    setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, available: next } : x)));
    const res = await fetch(`/api/admin/items/${encodeURIComponent(item.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ available: next }),
    });
    if (!res.ok) {
      setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, available: item.available } : x)));
      notify(false, "Durum güncellenemedi.");
      return;
    }
    notify(true, `${item.name_tr}: ${next ? "Satışta" : "Tükendi"}`);
    void loadMenu();
  };

  const handlePhotoUpload = async (file: File) => {
    if (!editing) return;
    const itemId = editing.id.trim() || toSlug(editing.name_tr);
    if (!itemId) {
      notify(false, "Önce ürün adını veya ID'yi yazın.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      notify(false, "Sadece JPG, PNG veya WEBP yüklenebilir.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify(false, "Dosya 5 MB'dan küçük olmalı.");
      return;
    }
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      const form = new FormData();
      form.append("file", compressed, `${itemId}.jpg`);
      form.append("itemId", itemId);
      if (editing.image) form.append("oldUrl", editing.image);
      const res = await fetch("/api/admin/upload", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !data.url) {
        notify(false, data.error || "Fotoğraf yüklenemedi.");
      } else {
        setEditing((cur) => (cur ? { ...cur, id: cur.id || itemId, image: data.url!, image_position: "" } : cur));
        notify(true, "Fotoğraf yüklendi. Kaydet'e basın.");
      }
    } catch {
      notify(false, "Fotoğraf işlenemedi.");
    } finally {
      setUploading(false);
    }
  };

  const saveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const payload = {
        ...editing,
        id: editing.id.trim() || toSlug(editing.name_tr),
        aliases: aliasesText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const url = isNew ? "/api/admin/items" : `/api/admin/items/${encodeURIComponent(editing.id)}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        notify(false, data.error || "Kaydedilemedi.");
      } else {
        notify(true, "Kaydedildi.");
        setEditing(null);
        await loadMenu();
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteItem = async () => {
    if (!editing || isNew) return;
    if (!window.confirm(`${editing.name_tr} silinsin mi?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/items/${encodeURIComponent(editing.id)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        notify(false, data.error || "Silinemedi.");
      } else {
        notify(true, "Ürün silindi.");
        setEditing(null);
        await loadMenu();
      }
    } finally {
      setSaving(false);
    }
  };

  const saveBulkPrices = async () => {
    const updates = Object.entries(priceDrafts)
      .map(([id, val]) => ({ id, price: Number(val) }))
      .filter((u) => Number.isFinite(u.price));
    if (!updates.length) {
      notify(false, "Değişen fiyat yok.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !data.ok) notify(false, data.error || "Fiyatlar kaydedilemedi.");
      else {
        notify(true, `${data.count} ürün fiyatı güncellendi.`);
        await loadMenu();
      }
    } finally {
      setSaving(false);
    }
  };

  const updateCategory = async (cat: AdminCategory, patch: Partial<AdminCategory>) => {
    const res = await fetch("/api/admin/categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cat.id, ...patch }),
    });
    if (!res.ok) notify(false, "Kategori güncellenemedi.");
    else {
      notify(true, `${cat.name_tr} güncellendi.`);
      await loadMenu();
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = newCat.id.trim() || toSlug(newCat.name_tr);
    const res = await fetch("/api/admin/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        name_tr: newCat.name_tr.trim(),
        name_en: newCat.name_en.trim() || newCat.name_tr.trim(),
        sort_order: categories.length + 1,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) notify(false, data.error || "Kategori eklenemedi.");
    else {
      setNewCat({ id: "", name_tr: "", name_en: "" });
      notify(true, "Kategori eklendi.");
      await loadMenu();
    }
  };

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .map((cat) => ({
        cat,
        items: items.filter(
          (i) =>
            i.category_id === cat.id &&
            (!q || i.name_tr.toLowerCase().includes(q) || i.name_en.toLowerCase().includes(q) || i.id.includes(q)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [categories, items, search]);

  if (auth === "checking") {
    return <main className="flex h-dvh items-center justify-center bg-[#07090f] text-[#f3f6fb]">Yükleniyor...</main>;
  }

  if (auth === "login") {
    return (
      <main className="flex h-dvh items-center justify-center bg-[#07090f] p-5 text-[#f3f6fb]">
        <form onSubmit={handleLogin} className="w-full max-w-sm space-y-4 rounded-3xl border border-[#d4af7a]/30 bg-white/[0.03] p-6">
          <p className="text-xs uppercase tracking-[0.22em] text-[#d4af7a]">Konuma Gel</p>
          <h1 className="font-display text-2xl">Menü Yönetimi / Admin</h1>
          {misconfigured ? (
            <p className="rounded-xl border border-red-400/40 bg-red-950/60 p-3 text-sm text-red-200">{misconfigured}</p>
          ) : (
            <>
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Yönetici PIN / Admin PIN"
                className="min-h-12 w-full rounded-xl border border-white/15 bg-black/40 px-4 text-base outline-none focus:border-[#d4af7a]"
                autoFocus
              />
              {loginErr && <p className="text-sm text-red-300">{loginErr}</p>}
              <button type="submit" className="min-h-12 w-full rounded-full bg-[#d4af7a] font-semibold text-[#1a1208]">
                Giriş Yap / Sign In
              </button>
            </>
          )}
        </form>
      </main>
    );
  }

  return (
    <main className="flex h-dvh flex-col bg-[#07090f] text-[#f3f6fb]">
      <header className="shrink-0 border-b border-white/10 bg-[#07090f]/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#d4af7a]">Konuma Gel · Admin</p>
            <h1 className="font-display text-xl">Menü Yönetimi</h1>
          </div>
          <button type="button" onClick={handleLogout} className="min-h-11 rounded-full border border-white/15 px-4 text-xs">
            Çıkış / Logout
          </button>
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {[
            { id: "items", label: "Ürünler / Items" },
            { id: "prices", label: "Hızlı Fiyat / Prices" },
            { id: "categories", label: "Kategoriler / Categories" },
            { id: "audit", label: "Son Değişiklikler / Log" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm ${
                tab === t.id ? "bg-[#d4af7a] font-semibold text-[#1a1208]" : "border border-white/15"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {toast && (
        <div
          className={`fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-medium shadow-xl ${
            toast.ok ? "bg-emerald-600 text-white" : "bg-red-700 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-16">
        {tab === "items" && (
          <div className="mx-auto max-w-4xl space-y-5">
            <div className="flex flex-wrap gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ürün ara / Search items..."
                className="min-h-12 flex-1 rounded-xl border border-white/15 bg-white/[0.04] px-4 text-sm outline-none focus:border-[#d4af7a]"
              />
              <button
                type="button"
                onClick={openNew}
                className="min-h-12 rounded-xl bg-[#d4af7a] px-4 text-sm font-semibold text-[#1a1208]"
              >
                + Yeni Ürün
              </button>
            </div>

            {grouped.map(({ cat, items: catItems }) => (
              <section key={cat.id} className="space-y-2">
                <h2 className="font-display border-b border-white/10 pb-1 text-lg text-[#d4af7a]">
                  {cat.name_tr} {!cat.visible && <span className="text-xs text-red-300">(Gizli)</span>}
                </h2>
                <div className="space-y-2">
                  {catItems.map((item) => (
                    <div
                      key={item.id}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 ${
                        item.available ? "border-white/10 bg-white/[0.03]" : "border-red-400/25 bg-red-950/20 opacity-75"
                      }`}
                    >
                      {item.image ? (
                        <img src={item.image} alt={item.name_tr} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white/5 text-xs text-[#d4af7a]">
                          Yok
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#f8f1e5]">
                          {item.name_tr}{" "}
                          {item.todays_special && (
                            <span className="ml-1 rounded-full bg-[#d4af7a]/20 px-2 py-0.5 text-[10px] text-[#d4af7a]">
                              Günün Özeli
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#d4af7a]">{item.price} ₺</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleAvailable(item)}
                        className={`min-h-11 shrink-0 rounded-full px-3 text-xs font-semibold ${
                          item.available
                            ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                            : "border border-red-400/50 bg-red-500/20 text-red-200"
                        }`}
                      >
                        {item.available ? "Satışta" : "Tükendi / Sold out"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="min-h-11 shrink-0 rounded-full border border-white/15 px-3.5 text-xs"
                      >
                        Düzenle
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {tab === "prices" && (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-[#c7cfe0]">Fiyatları değiştirip kaydedin:</p>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveBulkPrices()}
                className="min-h-12 rounded-full bg-[#d4af7a] px-5 text-sm font-semibold text-[#1a1208]"
              >
                Fiyatları Kaydet / Save
              </button>
            </div>
            <div className="space-y-2">
              {items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{item.name_tr}</span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step="1"
                    value={priceDrafts[item.id] ?? String(item.price)}
                    onChange={(e) => setPriceDrafts((cur) => ({ ...cur, [item.id]: e.target.value }))}
                    className="min-h-11 w-28 rounded-lg border border-white/15 bg-black/40 px-3 text-right text-sm"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "categories" && (
          <div className="mx-auto max-w-3xl space-y-4">
            <form onSubmit={addCategory} className="grid gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3 md:grid-cols-4">
              <input
                placeholder="Türkçe ad"
                value={newCat.name_tr}
                onChange={(e) => setNewCat((c) => ({ ...c, name_tr: e.target.value }))}
                className="min-h-11 rounded-lg border border-white/15 bg-black/40 px-3 text-sm"
              />
              <input
                placeholder="English name"
                value={newCat.name_en}
                onChange={(e) => setNewCat((c) => ({ ...c, name_en: e.target.value }))}
                className="min-h-11 rounded-lg border border-white/15 bg-black/40 px-3 text-sm"
              />
              <input
                placeholder="ID (opsiyonel)"
                value={newCat.id}
                onChange={(e) => setNewCat((c) => ({ ...c, id: e.target.value }))}
                className="min-h-11 rounded-lg border border-white/15 bg-black/40 px-3 text-sm"
              />
              <button type="submit" className="min-h-11 rounded-lg bg-[#d4af7a] text-sm font-semibold text-[#1a1208]">
                + Kategori Ekle
              </button>
            </form>
            <div className="space-y-2">
              {categories.map((cat) => (
                <div key={cat.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <input
                    defaultValue={cat.name_tr}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== cat.name_tr) {
                        void updateCategory(cat, { name_tr: e.target.value.trim() });
                      }
                    }}
                    className="min-h-11 min-w-[140px] flex-1 rounded-lg border border-white/15 bg-black/40 px-3 text-sm"
                  />
                  <input
                    defaultValue={cat.name_en}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== cat.name_en) {
                        void updateCategory(cat, { name_en: e.target.value.trim() });
                      }
                    }}
                    className="min-h-11 min-w-[140px] flex-1 rounded-lg border border-white/15 bg-black/40 px-3 text-sm"
                  />
                  <input
                    type="number"
                    defaultValue={cat.sort_order}
                    onBlur={(e) => void updateCategory(cat, { sort_order: Number(e.target.value) })}
                    className="min-h-11 w-20 rounded-lg border border-white/15 bg-black/40 px-2 text-center text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void updateCategory(cat, { visible: !cat.visible })}
                    className={`min-h-11 rounded-full px-3 text-xs font-semibold ${
                      cat.visible ? "bg-emerald-500/20 text-emerald-200" : "bg-red-500/20 text-red-200"
                    }`}
                  >
                    {cat.visible ? "Görünür" : "Gizli"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "audit" && (
          <div className="mx-auto max-w-3xl space-y-2">
            {audit.length === 0 && <p className="text-sm text-[#c7cfe0]">Henüz kayıt yok.</p>}
            {audit.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm">
                <span>{row.summary}</span>
                <span className="shrink-0 text-xs text-[#c7cfe0]/70">
                  {new Date(row.created_at).toLocaleString("tr-TR")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 md:items-center">
          <form
            onSubmit={saveItem}
            className="max-h-[94dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-3xl border border-[#d4af7a]/30 bg-[#10131a] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl">{isNew ? "Yeni Ürün / New Item" : editing.name_tr}</h2>
              <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-full border border-white/15 px-4 text-sm">
                Kapat
              </button>
            </div>

            {isNew && (
              <input
                value={editing.id}
                onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                placeholder="ID slug (boş bırakılırsa otomatik)"
                className="min-h-11 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
            )}

            <div className="grid gap-2 md:grid-cols-2">
              <input
                required
                value={editing.name_tr}
                onChange={(e) => setEditing({ ...editing, name_tr: e.target.value })}
                placeholder="Türkçe ad"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
              <input
                value={editing.name_en}
                onChange={(e) => setEditing({ ...editing, name_en: e.target.value })}
                placeholder="English name"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              <textarea
                rows={2}
                value={editing.description_tr}
                onChange={(e) => setEditing({ ...editing, description_tr: e.target.value })}
                placeholder="Türkçe açıklama"
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm"
              />
              <textarea
                rows={2}
                value={editing.description_en}
                onChange={(e) => setEditing({ ...editing, description_en: e.target.value })}
                placeholder="English description"
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <input
                type="number"
                min={0}
                max={100000}
                required
                value={editing.price}
                onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })}
                placeholder="Fiyat (₺)"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
              <input
                value={editing.portion}
                onChange={(e) => setEditing({ ...editing, portion: e.target.value })}
                placeholder="Porsiyon"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
              <select
                value={editing.category_id}
                onChange={(e) => setEditing({ ...editing, category_id: e.target.value })}
                className="min-h-11 rounded-xl border border-white/15 bg-[#0b0e16] px-3 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_tr}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={editing.sort_order}
                onChange={(e) => setEditing({ ...editing, sort_order: Number(e.target.value) })}
                placeholder="Sıra"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.featured}
                  onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
                />
                Öne Çıkan / Featured
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.todays_special}
                  onChange={(e) => setEditing({ ...editing, todays_special: e.target.checked })}
                />
                Günün Özel Yemeği / Today&apos;s Special
              </label>
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              <select
                value={editing.pairing_id ?? ""}
                onChange={(e) => setEditing({ ...editing, pairing_id: e.target.value || null })}
                className="min-h-11 rounded-xl border border-white/15 bg-[#0b0e16] px-3 text-sm"
              >
                <option value="">Yanına Öneri Yok / No Pairing</option>
                {items
                  .filter((x) => x.id !== editing.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name_tr}
                    </option>
                  ))}
              </select>
              <input
                value={aliasesText}
                onChange={(e) => setAliasesText(e.target.value)}
                placeholder="Alternatif kelimeler (virgülle)"
                className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm"
              />
            </div>

            {/* Photo upload */}
            <div className="space-y-2 rounded-2xl border border-white/10 p-3">
              <p className="text-xs uppercase tracking-wider text-[#d4af7a]">Fotoğraf / Picture</p>
              <div className="flex flex-wrap items-center gap-3">
                {editing.image && (
                  <img src={editing.image} alt="" className="h-20 w-24 rounded-xl object-cover" />
                )}
                <label className="flex min-h-12 cursor-pointer items-center rounded-full border border-[#d4af7a]/45 px-4 text-sm text-[#d4af7a]">
                  {uploading ? "Yükleniyor..." : "Fotoğraf Seç / Çek"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePhotoUpload(f);
                    }}
                  />
                </label>
                {editing.image && (
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, image: "", image_position: "" })}
                    className="min-h-12 rounded-full border border-red-400/40 px-4 text-sm text-red-200"
                  >
                    Resmi Kaldır / Remove
                  </button>
                )}
              </div>
            </div>

            {/* Sizes / Flavours */}
            <div className="space-y-2 rounded-2xl border border-white/10 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-[#d4af7a]">Seçenekler / Boyutlar (Sizes)</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      sizes: [...editing.sizes, { id: `opt-${Date.now()}`, label: { tr: "", en: "" }, priceDelta: 0 }],
                    })
                  }
                  className="rounded-full border border-white/15 px-3 py-1 text-xs"
                >
                  + Ekle
                </button>
              </div>
              {editing.sizes.map((s, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2">
                  <input
                    value={s.label.tr}
                    onChange={(e) => {
                      const next = [...editing.sizes];
                      next[idx] = { ...s, id: toSlug(e.target.value) || s.id, label: { ...s.label, tr: e.target.value } };
                      setEditing({ ...editing, sizes: next });
                    }}
                    placeholder="Türkçe"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <input
                    value={s.label.en}
                    onChange={(e) => {
                      const next = [...editing.sizes];
                      next[idx] = { ...s, label: { ...s.label, en: e.target.value } };
                      setEditing({ ...editing, sizes: next });
                    }}
                    placeholder="English"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <input
                    type="number"
                    value={s.priceDelta ?? 0}
                    onChange={(e) => {
                      const next = [...editing.sizes];
                      next[idx] = { ...s, priceDelta: Number(e.target.value) };
                      setEditing({ ...editing, sizes: next });
                    }}
                    placeholder="+₺"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, sizes: editing.sizes.filter((_, i) => i !== idx) })}
                    className="min-h-10 rounded-lg border border-red-400/40 text-xs text-red-200"
                  >
                    Sil
                  </button>
                </div>
              ))}
            </div>

            {/* Extras */}
            <div className="space-y-2 rounded-2xl border border-white/10 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-[#d4af7a]">Ekstralar (Extras)</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      extras: [...editing.extras, { id: `ext-${Date.now()}`, label: { tr: "", en: "" }, price: 0 }],
                    })
                  }
                  className="rounded-full border border-white/15 px-3 py-1 text-xs"
                >
                  + Ekle
                </button>
              </div>
              {editing.extras.map((ex, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2">
                  <input
                    value={ex.label.tr}
                    onChange={(e) => {
                      const next = [...editing.extras];
                      next[idx] = { ...ex, id: toSlug(e.target.value) || ex.id, label: { ...ex.label, tr: e.target.value } };
                      setEditing({ ...editing, extras: next });
                    }}
                    placeholder="Türkçe"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <input
                    value={ex.label.en}
                    onChange={(e) => {
                      const next = [...editing.extras];
                      next[idx] = { ...ex, label: { ...ex.label, en: e.target.value } };
                      setEditing({ ...editing, extras: next });
                    }}
                    placeholder="English"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <input
                    type="number"
                    value={ex.price ?? 0}
                    onChange={(e) => {
                      const next = [...editing.extras];
                      next[idx] = { ...ex, price: Number(e.target.value) };
                      setEditing({ ...editing, extras: next });
                    }}
                    placeholder="₺"
                    className="min-h-10 rounded-lg border border-white/15 bg-black/40 px-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, extras: editing.extras.filter((_, i) => i !== idx) })}
                    className="min-h-10 rounded-lg border border-red-400/40 text-xs text-red-200"
                  >
                    Sil
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {!isNew ? (
                <button type="button" onClick={() => void deleteItem()} className="min-h-12 rounded-full border border-red-400/50 px-5 text-sm text-red-200">
                  Ürünü Sil / Delete
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={saving}
                className="min-h-12 rounded-full bg-[#d4af7a] px-6 font-semibold text-[#1a1208]"
              >
                {saving ? "Kaydediliyor..." : "Kaydet / Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
