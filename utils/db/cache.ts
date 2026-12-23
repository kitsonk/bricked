import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { cache } from "@/utils/db/schema.ts";
import type { BLPriceGuide, BricklinkSearchResult } from "@/utils/types.ts";

const MARKETPLACE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const PRICE_GUIDE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const STORE_ITEMS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_HARD_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function normalizeCacheKeyPart(part: string | number): string {
  return typeof part === "string" ? part.toLowerCase() : String(part);
}

function marketplaceCacheKey(idItem: number, colorId: number | null, page: number, loc: string): string {
  return `${idItem}:${colorId ?? "all"}:${page}:${loc || "any"}`;
}

function priceGuideCacheKey(
  itemType: string,
  itemNo: string,
  colorId: number | null,
  newOrUsed: string,
  guideType: string,
  countryCode: string,
  currencyCode: string,
): string {
  return `${itemType}:${normalizeCacheKeyPart(itemNo)}:${colorId ?? "all"}:${newOrUsed}:${guideType}:${countryCode || "any"}:${currencyCode}`;
}

function storeItemsCacheKey(itemType: string, itemNo: string, colorId: number | null): string {
  return `${itemType}:${normalizeCacheKeyPart(itemNo)}:${colorId ?? "all"}`;
}

async function getCacheRow(namespace: string, key: string) {
  const row = db()
    .select({ value: cache.value, savedAt: cache.savedAt })
    .from(cache)
    .where(
      and(
        eq(cache.namespace, namespace),
        eq(cache.key, key),
        or(isNull(cache.expiresAt), gt(cache.expiresAt, Date.now())),
      ),
    )
    .get();
  return row ?? null;
}

function putCache(
  namespace: string,
  key: string,
  value: unknown,
  savedAt: string | null,
  expiresAt: number | null,
): void {
  db()
    .insert(cache)
    .values({ namespace, key, value, savedAt, expiresAt })
    .onConflictDoUpdate({
      target: [cache.namespace, cache.key],
      set: { value, savedAt, expiresAt },
    })
    .run();
}

export async function getMarketplaceCache(
  idItem: number,
  colorId: number | null,
  page: number,
  loc: string,
): Promise<{ data: unknown; savedAt: string | null } | null> {
  const row = await getCacheRow("marketplace_cache", marketplaceCacheKey(idItem, colorId, page, loc));
  return row ? { data: row.value, savedAt: row.savedAt } : null;
}

export async function saveMarketplaceCache(
  idItem: number,
  colorId: number | null,
  page: number,
  loc: string,
  data: unknown,
): Promise<void> {
  putCache(
    "marketplace_cache",
    marketplaceCacheKey(idItem, colorId, page, loc),
    data,
    new Date().toISOString(),
    Date.now() + CACHE_HARD_TTL_MS,
  );
}

export function isMarketplaceCacheFresh(savedAt: string | null, nowMs = Date.now()): boolean {
  return savedAt !== null && nowMs - Date.parse(savedAt) < MARKETPLACE_CACHE_TTL_MS;
}

export async function getPriceGuideCache(
  itemType: string,
  itemNo: string,
  colorId: number | null,
  newOrUsed: string,
  guideType: string,
  countryCode: string,
  currencyCode: string,
): Promise<{ guide: BLPriceGuide; savedAt: string } | null> {
  const row = await getCacheRow(
    "price_guide_cache",
    priceGuideCacheKey(itemType, itemNo, colorId, newOrUsed, guideType, countryCode, currencyCode),
  );
  if (!row || row.savedAt === null) return null;
  return { guide: row.value as BLPriceGuide, savedAt: row.savedAt };
}

export async function savePriceGuideCache(
  itemType: string,
  itemNo: string,
  colorId: number | null,
  newOrUsed: string,
  guideType: string,
  countryCode: string,
  currencyCode: string,
  guide: BLPriceGuide,
): Promise<void> {
  putCache(
    "price_guide_cache",
    priceGuideCacheKey(itemType, itemNo, colorId, newOrUsed, guideType, countryCode, currencyCode),
    guide,
    new Date().toISOString(),
    Date.now() + CACHE_HARD_TTL_MS,
  );
}

export function isPriceGuideCacheFresh(savedAt: string | null, nowMs = Date.now()): boolean {
  return savedAt !== null && nowMs - Date.parse(savedAt) < PRICE_GUIDE_CACHE_TTL_MS;
}

export async function getStoreItemsCache(
  itemType: string,
  itemNo: string,
  colorId: number | null,
): Promise<unknown[] | null> {
  const row = await getCacheRow("store_items_cache", storeItemsCacheKey(itemType, itemNo, colorId));
  return row ? (row.value as unknown[]) : null;
}

export async function saveStoreItemsCache(
  itemType: string,
  itemNo: string,
  colorId: number | null,
  items: unknown[],
): Promise<void> {
  putCache(
    "store_items_cache",
    storeItemsCacheKey(itemType, itemNo, colorId),
    items,
    null,
    Date.now() + STORE_ITEMS_CACHE_TTL_MS,
  );
}

export async function getOrderMessageCountCache(orderId: number): Promise<number | null> {
  const row = await getCacheRow("order_message_count_cache", normalizeCacheKeyPart(orderId));
  return row ? (row.value as number) : null;
}

export async function saveOrderMessageCountCache(orderId: number, count: number): Promise<void> {
  putCache("order_message_count_cache", normalizeCacheKeyPart(orderId), count, null, Date.now() + 60_000);
}

export async function getBricklinkItemSearch(itemId: string): Promise<BricklinkSearchResult | null> {
  const row = await getCacheRow("bricklink_item_search", normalizeCacheKeyPart(itemId));
  return row ? (row.value as BricklinkSearchResult) : null;
}

export async function saveBricklinkItemSearch(itemId: string, result: BricklinkSearchResult): Promise<void> {
  putCache("bricklink_item_search", normalizeCacheKeyPart(itemId), result, null, null);
}
