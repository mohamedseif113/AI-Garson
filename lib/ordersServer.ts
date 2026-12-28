import type { Order, PaymentMethod, PaymentStatus } from "./types";

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export function sbHeaders(key: string, prefer?: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...(prefer ? { Prefer: prefer } : {}),
  };
}

export function computeOrderTotal(payload: Order): number {
  if (Array.isArray(payload.lines) && payload.lines.length > 0) {
    return payload.lines.reduce((sum, line) => {
      const unit = Math.max(0, Number(line.unitPrice) || 0);
      const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
      return sum + unit * qty;
    }, 0);
  }
  return Math.max(0, Number(payload.total) || 0);
}

export type OrderRow = {
  id?: string;
  payload?: Order;
  status?: Order["status"];
  payment_method?: PaymentMethod | null;
  payment_status?: PaymentStatus;
  payment_channel?: string | null;
  bill_requested_at?: string | null;
};
