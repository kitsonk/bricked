import {
  getBricklinkItemSearch,
  getMarketplaceCache,
  isMarketplaceCacheFresh,
  saveBricklinkItemSearch,
  saveMarketplaceCache,
} from "@/utils/db/cache.ts";
import {
  bricklinkAjaxHeaders,
  coalesced,
  fetchWithBackoff,
  isBricklinkAjaxCoolingDown,
} from "@/utils/bricklinkAjax.ts";
import type { BricklinkSearchResult } from "@/utils/types.ts";
import { getLogger } from "@/utils/log.ts";
import { MARKETPLACE_PAGE_SIZE } from "@/utils/format.ts";

const logger = getLogger(["bricked", "marketplace"]);

export interface ResolvedItem {
  idItem: number | null;
  name: string | null;
  /** True when the lookup was skipped (cooldown) or failed — distinct from "item not found". */
  unavailable: boolean;
}

/**
 * Resolve a catalogue item number to BrickLink's internal item ID, from the
 * search cache or the catalogue search endpoint. Never throws: on cooldown or
 * upstream failure returns nulls with `unavailable: true` so callers can
 * degrade gracefully instead of failing the whole request.
 */
export async function resolveIdItem(itemNo: string, itemType: string): Promise<ResolvedItem> {
  const cached = await getBricklinkItemSearch(itemNo);
  const firstItem = cached?.result?.typeList?.[0]?.items?.[0] ?? null;
  if (firstItem) return { idItem: firstItem.idItem, name: firstItem.strItemName ?? null, unavailable: false };

  if (isBricklinkAjaxCoolingDown()) {
    logger.debug`Search skipped for ${itemNo}: bricklink ajax cooldown active`;
    return { idItem: null, name: null, unavailable: true };
  }

  const searchUrl = new URL("https://www.bricklink.com/ajax/clone/search/searchproduct.ajax");
  searchUrl.searchParams.set("q", itemNo);
  try {
    const json = await coalesced(`search:${itemNo.toLowerCase()}`, async () => {
      const resp = await fetchWithBackoff(searchUrl, bricklinkAjaxHeaders(itemType, itemNo));
      if (!resp.ok) throw new Error(`Search upstream HTTP ${resp.status}`);
      return (await resp.json()) as BricklinkSearchResult;
    });
    if (json.returnCode === 0) {
      await saveBricklinkItemSearch(itemNo, json);
      const item = json.result?.typeList?.[0]?.items?.[0] ?? null;
      return { idItem: item?.idItem ?? null, name: item?.strItemName ?? null, unavailable: false };
    }
    return { idItem: null, name: null, unavailable: false };
  } catch (err) {
    logger.warn`Search fetch failed for ${itemNo}: ${String(err)}`;
    return { idItem: null, name: null, unavailable: true };
  }
}

export interface MarketplacePage {
  /** Raw upstream/cached payload, unparsed. */
  data: unknown;
  stale: boolean;
  staleAt: string | null;
  error: string | null;
}

/**
 * Fetch one page of marketplace listings for an internal item ID, with the
 * 15-minute KV cache and stale fallback shared by the marketplace and pricing
 * routes. Never throws: on cooldown or upstream failure returns the cached
 * page marked stale, or empty data with `error` set.
 */
export async function fetchMarketplacePage(
  idItem: number,
  itemType: string,
  itemNo: string,
  colorId: number | null,
  page: number,
  loc: string,
): Promise<MarketplacePage> {
  const cached = await getMarketplaceCache(idItem, colorId, page, loc);
  if (cached && isMarketplaceCacheFresh(cached.savedAt)) {
    return { data: cached.data, stale: false, staleAt: null, error: null };
  }

  let upstreamError: string | null = null;
  if (isBricklinkAjaxCoolingDown()) {
    upstreamError = "BrickLink ajax endpoint cooling down; upstream skipped";
  } else {
    const url = new URL("https://www.bricklink.com/ajax/clone/catalogifs.ajax");
    url.searchParams.set("itemid", String(idItem));
    if (loc) url.searchParams.set("loc", loc);
    url.searchParams.set("rpp", String(MARKETPLACE_PAGE_SIZE));
    url.searchParams.set("pi", String(page));
    if (colorId !== null && colorId > 0) url.searchParams.set("color", String(colorId));
    try {
      const json = await coalesced(`marketplace:${idItem}:${colorId ?? "all"}:${page}:${loc}`, async () => {
        const resp = await fetchWithBackoff(url, bricklinkAjaxHeaders(itemType, itemNo));
        if (!resp.ok) throw new Error(`Upstream HTTP ${resp.status}`);
        return (await resp.json()) as unknown;
      });
      await saveMarketplaceCache(idItem, colorId, page, loc, json);
      return { data: json, stale: false, staleAt: null, error: null };
    } catch (err) {
      upstreamError = String(err);
      logger.warn`Marketplace page fetch failed for ${itemNo} page ${page}: ${upstreamError}`;
    }
  }

  if (cached) {
    return { data: cached.data, stale: true, staleAt: cached.savedAt, error: upstreamError };
  }
  return { data: { list: [] }, stale: false, staleAt: null, error: upstreamError };
}
