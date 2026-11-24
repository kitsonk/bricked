import type {
  BLCatalogItem,
  BLColor,
  BLInventory,
  BLItemColor,
  BLItemImage,
  BLMemberRating,
  BLNotification,
  BLOrder,
  BLOrderItem,
  BLOrderMessage,
  BLOrderSummary,
  BLPriceGuide,
  BLShippingMethod,
  BLSubsetEntry,
  BricklinkCredentials,
} from "@/utils/types.ts";
import { buildOAuthHeader } from "@/utils/oauth.ts";
import { getLogger } from "@/utils/log.ts";

const BASE_URL = "https://api.bricklink.com/api/store/v1";

/** Fail a hanging upstream fast instead of holding the page (and its connection) open. */
const REQUEST_TIMEOUT_MS = 15_000;

const ITEM_TYPE_API: Record<string, string> = {
  S: "SET",
  P: "PART",
  M: "MINIFIG",
  B: "BOOK",
  G: "GEAR",
  C: "CATALOG",
  I: "INSTRUCTION",
  O: "ORIGINAL_BOX",
};
const logger = getLogger(["bricked", "bricklink"]);

interface BLResponse<T> {
  meta: { code: number; message: string; description: string };
  data: T;
}

export class BricklinkClient {
  constructor(private creds: BricklinkCredentials) {}

  async get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${BASE_URL}${path}`);
    for (const [k, v] of Object.entries(query)) {
      url.searchParams.set(k, v);
    }
    // URLSearchParams encodes commas as %2C, but BrickLink requires literal commas
    // in multi-value parameters (e.g. status=PENDING,PAID). Setting .search
    // directly preserves literal commas since they are not in the special-query
    // percent-encode set, allowing the URL object to be used for both signing and fetch.
    url.search = url.search.replaceAll("%2C", ",");
    logger.debug`GET ${url.toString()}`;
    const auth = await buildOAuthHeader("GET", url, this.creds);
    const resp = await fetch(url, {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    logger.debug`GET ${url.pathname} → HTTP ${resp.status}`;
    if (!resp.ok) {
      const text = await resp.text();
      logger.error`BrickLink HTTP error ${resp.status} for GET ${url.pathname}: ${text}`;
      throw new Error(`BrickLink HTTP ${resp.status}: ${text}`);
    }
    const body: BLResponse<T> = await resp.json();
    logger.debug`GET ${url.pathname} meta: code=${body.meta.code} message=${body.meta.message}`;
    if (body.meta.code !== 200) {
      logger.error`BrickLink API error for GET ${url.pathname}: ${body.meta.code} ${body.meta.description}`;
      throw new Error(`BrickLink API error ${body.meta.code}: ${body.meta.description}`);
    }
    return body.data;
  }

  async getOrders(direction: "in" | "out" = "in", filed = false, statuses?: string[]): Promise<BLOrderSummary[]> {
    const query: Record<string, string> = { direction };
    if (filed) query.filed = "true";
    if (statuses?.length) query.status = statuses.join(",");
    logger.debug`getOrders direction=${direction} filed=${filed} statuses=${statuses?.join(",") ?? "(none)"}`;
    const data = await this.get<BLOrderSummary[] | null>("/orders", query);
    const orders = data ?? [];
    logger.debug`getOrders returned ${orders.length} order(s)`;
    return orders;
  }

  async getOrderItems(orderId: number): Promise<BLOrderItem[]> {
    // The API returns an array of batches; flatten them.
    const batches = await this.get<BLOrderItem[][]>(`/orders/${orderId}/items`);
    return batches.flat();
  }

  async getOrderMessages(orderId: number): Promise<BLOrderMessage[]> {
    const data = await this.get<BLOrderMessage[] | null>(`/orders/${orderId}/messages`);
    return data ?? [];
  }

  getNotifications(): Promise<BLNotification[]> {
    return this.get<BLNotification[]>("/notifications");
  }

  async getShippingMethods(): Promise<BLShippingMethod[]> {
    const data = await this.get<BLShippingMethod[] | null>("/settings/shipping_methods");
    return data ?? [];
  }

  getOrder(orderId: number): Promise<BLOrder> {
    return this.get<BLOrder>(`/orders/${orderId}`);
  }

  async updateOrderStatus(orderId: number, status: string): Promise<void> {
    const url = new URL(`${BASE_URL}/orders/${orderId}/status`);
    const auth = await buildOAuthHeader("PUT", url, this.creds);
    const resp = await fetch(url, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ field: "status", value: status }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (resp.status === 204) return;
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`BrickLink HTTP ${resp.status}: ${text}`);
    }
    const body: BLResponse<unknown> = await resp.json();
    if (body.meta.code !== 200) {
      throw new Error(`BrickLink API error ${body.meta.code}: ${body.meta.description}`);
    }
  }

  async updateOrderShipping(
    orderId: number,
    data: { date_shipped: string; tracking_no: string; tracking_link: string },
  ): Promise<void> {
    const url = new URL(`${BASE_URL}/orders/${orderId}/shipping`);
    const auth = await buildOAuthHeader("PUT", url, this.creds);
    const resp = await fetch(url, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`BrickLink HTTP ${resp.status}: ${text}`);
    }
    const body: BLResponse<unknown> = await resp.json();
    if (body.meta.code !== 200) {
      throw new Error(`BrickLink API error ${body.meta.code}: ${body.meta.description}`);
    }
  }

  getColors(): Promise<BLColor[]> {
    return this.get<BLColor[]>("/colors");
  }

  getItemColors(itemType: string, itemNo: string): Promise<BLItemColor[]> {
    const apiType = ITEM_TYPE_API[itemType] ?? itemType;
    return this.get<BLItemColor[]>(`/items/${encodeURIComponent(apiType)}/${encodeURIComponent(itemNo)}/colors`);
  }

  getPriceGuide(
    itemType: string,
    itemNo: string,
    opts: {
      colorId?: number;
      guideType?: "stock" | "sold";
      newOrUsed?: "N" | "U";
      countryCode?: string;
      currencyCode?: string;
    } = {},
  ): Promise<BLPriceGuide> {
    const apiType = ITEM_TYPE_API[itemType] ?? itemType;
    const query: Record<string, string> = {};
    if (opts.colorId !== undefined) query.color_id = String(opts.colorId);
    if (opts.guideType) query.guide_type = opts.guideType;
    if (opts.newOrUsed) query.new_or_used = opts.newOrUsed;
    if (opts.countryCode) query.country_code = opts.countryCode;
    if (opts.currencyCode) query.currency_code = opts.currencyCode;
    return this.get<BLPriceGuide>(`/items/${encodeURIComponent(apiType)}/${encodeURIComponent(itemNo)}/price`, query);
  }

  getCatalogItem(itemType: string, itemNo: string): Promise<BLCatalogItem> {
    const apiType = ITEM_TYPE_API[itemType] ?? itemType;
    return this.get<BLCatalogItem>(`/items/${encodeURIComponent(apiType)}/${encodeURIComponent(itemNo)}`);
  }

  getItemImage(itemType: string, itemNo: string, colorId: number): Promise<BLItemImage> {
    const apiType = ITEM_TYPE_API[itemType] ?? itemType;
    return this.get<BLItemImage>(
      `/items/${encodeURIComponent(apiType)}/${encodeURIComponent(itemNo)}/images/${colorId}`,
    );
  }

  getSubsets(itemType: string, itemNo: string): Promise<BLSubsetEntry[]> {
    const apiType = ITEM_TYPE_API[itemType] ?? itemType;
    return this.get<BLSubsetEntry[]>(`/items/${encodeURIComponent(apiType)}/${encodeURIComponent(itemNo)}/subsets`);
  }

  async getStoreInventories(itemType: string, colorId?: number): Promise<BLInventory[]> {
    const query: Record<string, string> = { item_type: (ITEM_TYPE_API[itemType] ?? itemType).toLowerCase() };
    if (colorId !== undefined) query.color_id = String(colorId);
    const data = await this.get<BLInventory[] | null>("/inventories", query);
    return data ?? [];
  }

  getMemberRating(username: string): Promise<BLMemberRating> {
    return this.get<BLMemberRating>(`/members/${encodeURIComponent(username)}/ratings`);
  }

  async sendDriveThru(orderId: number): Promise<void> {
    const url = new URL(`${BASE_URL}/orders/${orderId}/drive_thru`);
    const auth = await buildOAuthHeader("POST", url, this.creds);
    const resp = await fetch(url, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ mail_me: false }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`BrickLink HTTP ${resp.status}: ${text}`);
    }
    const body: BLResponse<unknown> = await resp.json();
    if (body.meta.code !== 200) {
      throw new Error(`BrickLink API error ${body.meta.code}: ${body.meta.description}`);
    }
  }
}
