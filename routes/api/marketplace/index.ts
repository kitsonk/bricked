import type { APIContext } from "astro";
import { getCredentials } from "@/utils/credentials.ts";
import { getStoreItemsCache, saveStoreItemsCache } from "@/utils/db/cache.ts";
import { getColor } from "@/utils/db/catalog.ts";
import { BricklinkClient } from "@/utils/bricklink.ts";
import type { BLCatalogItem, BLSubsetEntry } from "@/utils/types.ts";
import { getLogger } from "@/utils/log.ts";
import { MARKETPLACE_PAGE_SIZE } from "@/utils/format.ts";
import { fetchMarketplacePage, resolveIdItem } from "@/utils/marketplace.ts";

const logger = getLogger(["bricked", "marketplace"]);

/** Country scope for the marketplace listing fetch, and the cache partition that goes with it. */
const MARKETPLACE_LOC = "AU";

export async function GET({ url }: APIContext): Promise<Response> {
  const itemid = url.searchParams.get("itemid");
  if (!itemid) {
    return Response.json({ error: "itemid is required" }, { status: 400 });
  }
  const itemtype = url.searchParams.get("itemtype") ?? "S";
  // colorid absent  → initial lookup: fetch marketplace + item colors + catalog item
  // colorid="all"   → color cleared back to All: fetch marketplace only
  // colorid=N (int) → specific color: fetch marketplace filtered by N + color-specific image
  const coloridParam = url.searchParams.get("colorid");
  const colorIdNum = coloridParam && coloridParam !== "all" ? parseInt(coloridParam, 10) : null;
  const pageParam = parseInt(url.searchParams.get("page") ?? "1", 10);
  const page = Number.isNaN(pageParam) || pageParam < 1 ? 1 : pageParam;
  // list_only=true → page navigation: skip store + image fetches, return only marketplace listing data
  const listOnly = url.searchParams.get("list_only") === "true";

  // Resolve the internal BrickLink item ID; never fail the whole request
  // if the search endpoint is rate-limited or unreachable.
  const { idItem } = await resolveIdItem(itemid, itemtype);

  const creds = getCredentials();
  const client = creds ? new BricklinkClient(creds) : null;
  const isInitial = coloridParam === null;

  // API-client calls (colors, catalog, subsets, image) are independent of
  // idItem and should succeed even when www.bricklink.com/ajax is throttled.
  const colorsPromise =
    isInitial && client
      ? client
          .getItemColors(itemtype, itemid)
          .then((itemColors) =>
            Promise.all(
              itemColors.map(async (ic) => {
                const kvColor = await getColor(ic.color_id);
                return { color_id: ic.color_id, color_name: kvColor?.color_name ?? ic.color_name };
              }),
            ),
          )
          .catch(() => [] as { color_id: number; color_name: string }[])
      : Promise.resolve([] as { color_id: number; color_name: string }[]);

  const catalogItemPromise: Promise<BLCatalogItem | null> =
    isInitial && client ? client.getCatalogItem(itemtype, itemid).catch(() => null) : Promise.resolve(null);

  const imageUrlPromise: Promise<string | null> =
    !listOnly && colorIdNum !== null && colorIdNum > 0 && client
      ? client
          .getItemImage(itemtype, itemid, colorIdNum)
          .then((img) => img.thumbnail_url ?? null)
          .catch((err) => {
            logger.warn`getItemImage failed for ${itemtype}/${itemid} color ${colorIdNum}: ${String(err)}`;
            return null;
          })
      : Promise.resolve(null);

  const subsetsPromise: Promise<BLSubsetEntry[]> =
    isInitial && client && (itemtype === "S" || itemtype === "M")
      ? client.getSubsets(itemtype, itemid).catch(() => [])
      : Promise.resolve([]);

  // Phase 1: Marketplace listings – the shared helper never throws, so a
  // 429/403/non-ok upstream response cannot kill the API-client data.
  const marketplacePromise = (async () => {
    if (!idItem) {
      return {
        data: { list: [], total_count: 0 } as Record<string, unknown>,
        error: "Item not found" as string | null,
        stale: false,
        staleAt: null as string | null,
      };
    }
    const result = await fetchMarketplacePage(idItem, itemtype, itemid, colorIdNum, page, MARKETPLACE_LOC);
    return {
      // The helper's empty fallback carries no total_count; this endpoint's
      // response shape always does.
      data: { total_count: 0, ...(result.data as Record<string, unknown>) },
      error: result.error,
      stale: result.stale,
      staleAt: result.staleAt,
    };
  })();

  // Phase 2: Store items – fetch the store's own lots through the official
  // BrickLink Store API. The store.bricklink.com scrape is WAF-blocked for
  // server-side fetch (needs browser session cookies + aws-waf-token).
  const storePromise = listOnly
    ? Promise.resolve(null)
    : (async () => {
        if (!client) return [];
        try {
          const cached = await getStoreItemsCache(itemtype, itemid, colorIdNum);
          if (cached) {
            logger.debug`Store items cache hit for ${itemid} color=${colorIdNum ?? "all"}`;
            return cached;
          }
          const inventories = await client.getStoreInventories(
            itemtype,
            colorIdNum && colorIdNum > 0 ? colorIdNum : undefined,
          );
          const items = inventories
            .filter((inv) => inv.item.no.toLowerCase() === itemid.toLowerCase())
            .map((inv) => ({
              invQty: inv.quantity,
              nativePrice: `AU ${parseFloat(inv.unit_price).toFixed(2)}`,
              invNew: inv.new_or_used === "N" ? "New" : "Used",
              invDescription: inv.description,
            }));
          await saveStoreItemsCache(itemtype, itemid, colorIdNum, items);
          return items;
        } catch (err) {
          logger.warn`Store fetch failed for ${itemid}: ${String(err)}`;
          return [];
        }
      })();

  let marketplaceResult: {
    data: Record<string, unknown>;
    error: string | null;
    stale: boolean;
    staleAt: string | null;
  };
  let storeItems: unknown[] | null;
  let colors: { color_id: number; color_name: string }[];
  let catalogItem: BLCatalogItem | null;
  let imageUrl: string | null;
  let subsets: BLSubsetEntry[];

  try {
    [marketplaceResult, storeItems, colors, catalogItem, imageUrl, subsets] = await Promise.all([
      marketplacePromise,
      storePromise,
      colorsPromise,
      catalogItemPromise,
      imageUrlPromise,
      subsetsPromise,
    ]);
  } catch (err) {
    // Safety net – every promise above is now self-catch()ing, so this
    // branch is effectively unreachable, but kept for defence in depth.
    return Response.json({ error: String(err) }, { status: 502 });
  }

  const partCount =
    subsets.length > 0 ? subsets.reduce((sum, s) => sum + s.entries.reduce((n, e) => n + e.quantity, 0), 0) : null;

  // Phase 3: Return everything we have; include marketplaceError so the UI
  // can show a helpful message without losing the catalog/colors data.
  return Response.json({
    ...marketplaceResult.data,
    colors,
    catalogItem,
    imageUrl,
    partCount,
    idItem,
    pageSize: MARKETPLACE_PAGE_SIZE,
    ...(marketplaceResult.error ? { marketplaceError: marketplaceResult.error } : {}),
    ...(marketplaceResult.stale ? { marketplaceStale: true, marketplaceStaleAt: marketplaceResult.staleAt } : {}),
    ...(!listOnly && storeItems != null ? { storeItems } : {}),
  });
}
