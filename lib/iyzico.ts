import crypto from "node:crypto";
import type { CartLine } from "./types";

export type IyzicoConfig = {
  apiKey: string;
  secretKey: string;
  baseUrl: string;
  appBaseUrl: string;
};

export function getIyzicoConfig(): IyzicoConfig | null {
  const apiKey = process.env.IYZICO_API_KEY?.trim();
  const secretKey = process.env.IYZICO_SECRET_KEY?.trim();
  const baseUrl = (process.env.IYZICO_BASE_URL?.trim() || "https://sandbox-api.iyzipay.com").replace(/\/$/, "");
  const appBaseUrl = process.env.APP_BASE_URL?.trim().replace(/\/$/, "");
  if (!apiKey || !secretKey || !appBaseUrl) return null;
  return { apiKey, secretKey, baseUrl, appBaseUrl };
}

function buildAuthHeader(cfg: IyzicoConfig, uriPath: string, bodyString: string) {
  const randomKey = `${Date.now()}${crypto.randomBytes(6).toString("hex")}`;
  const signature = crypto
    .createHmac("sha256", cfg.secretKey)
    .update(`${randomKey}${uriPath}${bodyString}`)
    .digest("hex");
  const payload = `apiKey:${cfg.apiKey}&randomKey:${randomKey}&signature:${signature}`;
  const encoded = Buffer.from(payload, "utf8").toString("base64");
  return {
    randomKey,
    authorization: `IYZWSv2 ${encoded}`,
  };
}

export async function iyzicoPost<T>(cfg: IyzicoConfig, uriPath: string, body: Record<string, unknown>): Promise<T> {
  const bodyString = JSON.stringify(body);
  const { randomKey, authorization } = buildAuthHeader(cfg, uriPath, bodyString);
  const res = await fetch(`${cfg.baseUrl}${uriPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorization,
      "x-iyzi-rnd": randomKey,
    },
    body: bodyString,
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`iyzico HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export type CheckoutInitResponse = {
  status?: string;
  errorMessage?: string;
  errorCode?: string;
  conversationId?: string;
  token?: string;
  paymentPageUrl?: string;
};

export type CheckoutRetrieveResponse = {
  status?: string;
  errorMessage?: string;
  errorCode?: string;
  conversationId?: string;
  token?: string;
  paymentStatus?: string;
  paidPrice?: number | string;
  price?: number | string;
  currency?: string;
};

export async function initializeCheckoutForm(
  cfg: IyzicoConfig,
  params: {
    table: number;
    amount: number;
    conversationId: string;
    basketId: string;
    lines: CartLine[];
    clientIp: string;
    locale?: "tr" | "en";
  },
): Promise<CheckoutInitResponse> {
  const totalStr = params.amount.toFixed(2);
  let domainHost = "konumagel.local";
  try {
    domainHost = new URL(cfg.appBaseUrl).hostname || domainHost;
  } catch {
    /* ignore */
  }

  const basketItems = params.lines
    .filter((l) => l.unitPrice * l.quantity > 0)
    .map((l, idx) => ({
      id: `${l.itemId}-${idx + 1}`,
      name: (l.name.tr || l.itemId).slice(0, 80),
      category1: "Restoran",
      itemType: "PHYSICAL",
      price: (l.unitPrice * l.quantity).toFixed(2),
    }));

  const itemsSum = basketItems.reduce((s, item) => s + Number(item.price), 0);
  const finalBasketItems =
    basketItems.length > 0 && Math.abs(itemsSum - params.amount) < 0.01
      ? basketItems
      : [
          {
            id: `table-${params.table}`,
            name: `Masa ${params.table} Hesap`,
            category1: "Restoran",
            itemType: "PHYSICAL",
            price: totalStr,
          },
        ];

  const payload = {
    locale: params.locale === "en" ? "en" : "tr",
    conversationId: params.conversationId,
    price: totalStr,
    paidPrice: totalStr,
    currency: "TRY",
    basketId: params.basketId,
    paymentGroup: "PRODUCT",
    callbackUrl: `${cfg.appBaseUrl}/api/bill/pay/callback`,
    enabledInstallments: [1],
    buyer: {
      id: `GUEST-T${params.table}`,
      name: "Misafir",
      surname: "Konuk",
      gsmNumber: "+905550000000",
      email: `misafir@${domainHost}`,
      identityNumber: "11111111111",
      registrationAddress: "Nalbantoglu Carsisi, Bursa",
      ip: params.clientIp || "127.0.0.1",
      city: "Bursa",
      country: "Turkey",
    },
    shippingAddress: {
      contactName: "Misafir Konuk",
      city: "Bursa",
      country: "Turkey",
      address: "Nalbantoglu Carsisi, Bursa",
    },
    billingAddress: {
      contactName: "Misafir Konuk",
      city: "Bursa",
      country: "Turkey",
      address: "Nalbantoglu Carsisi, Bursa",
    },
    basketItems: finalBasketItems,
  };

  return iyzicoPost<CheckoutInitResponse>(cfg, "/payment/iyzipos/checkoutform/initialize/auth/ecom", payload);
}

export async function retrieveCheckoutForm(
  cfg: IyzicoConfig,
  token: string,
  conversationId: string,
): Promise<CheckoutRetrieveResponse> {
  return iyzicoPost<CheckoutRetrieveResponse>(cfg, "/payment/iyzipos/checkoutform/auth/ecom/detail", {
    locale: "tr",
    conversationId,
    token,
  });
}
