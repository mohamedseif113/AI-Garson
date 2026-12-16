import type { Order, OrderStatus } from "./types";

export const ORDER_KEY = "ai-garson.orders.v1";

export function readOrders(): Order[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ORDER_KEY);
    const parsed = raw ? (JSON.parse(raw) as Order[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOrders(orders: Order[]) {
  window.localStorage.setItem(ORDER_KEY, JSON.stringify(orders));
  window.dispatchEvent(new Event("ai-garson-orders"));
}

export function upsertOrder(order: Order) {
  const orders = readOrders();
  const next = [order, ...orders.filter((item) => item.id !== order.id)];
  writeOrders(next);
  return next;
}

export function updateOrderStatus(id: string, status: OrderStatus) {
  const orders = readOrders().map((order) => (order.id === id ? { ...order, status } : order));
  writeOrders(orders);
  return orders;
}

export type SyncOrderResult = {
  ok: boolean;
  configured: boolean;
  saved: boolean;
  order?: Order;
  error?: string;
};

export async function syncOrder(order: Order): Promise<SyncOrderResult> {
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(order),
    });
    const data = (await response.json().catch(() => ({}))) as {
      configured?: boolean;
      saved?: boolean;
      order?: Order;
      error?: string;
    };
    if (!response.ok || (data.configured && !data.saved)) {
      return {
        ok: false,
        configured: Boolean(data.configured),
        saved: false,
        error: data.error || `Order save failed (${response.status}).`,
      };
    }
    const finalOrder = data.order ?? order;
    upsertOrder(finalOrder);
    return { ok: true, configured: Boolean(data.configured), saved: Boolean(data.saved), order: finalOrder };
  } catch {
    return { ok: false, configured: false, saved: false, error: "Network error while saving order." };
  }
}

export async function syncStatus(id: string, status: OrderStatus) {
  updateOrderStatus(id, status);
  try {
    await fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
  } catch {
    return { configured: false };
  }
}
