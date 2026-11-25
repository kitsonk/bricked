import { useSignal, type Signal } from "@preact/signals";

export type ItemType = "S" | "P" | "M" | "B" | "G" | "C" | "I" | "O";

export type MarketplaceItem = {
  strStorename: string;
  n4SellerFeedbackScore: number;
  n4Qty: number;
  mInvSalePrice: string;
  codeNew: string;
  strDesc: string;
};

export type ItemColor = {
  color_id: number;
  color_name: string;
};

export type CatalogItem = {
  name: string;
  image_url: string;
  year_released: number;
  is_obsolete: boolean;
};

export type StoreItem = {
  invQty: number;
  nativePrice: string;
  invNew: string;
  invDescription: string;
};

/**
 * Marketplace browsing state and fetching for the inventory island: item
 * lookup, per-colour refresh, and page navigation against /api/marketplace.
 * Render and form state stay in the component; this hook owns the data job.
 */
export function useMarketplace(itemId: Signal<string>, itemType: Signal<ItemType>) {
  const marketplaceItems = useSignal<MarketplaceItem[] | null>(null);
  const marketplaceLoading = useSignal(false);
  const storeLoading = useSignal(false);
  const marketplaceError = useSignal<string | null>(null);
  const marketplaceStale = useSignal(false);
  const marketplaceStaleAt = useSignal<string | null>(null);
  const marketplacePage = useSignal(1);
  const marketplaceTotalCount = useSignal<number | null>(null);
  const marketplacePageSize = useSignal<number>(10);
  const itemColors = useSignal<ItemColor[]>([]);
  const selectedColorId = useSignal<number | null>(null); // null = All
  const catalogItem = useSignal<CatalogItem | null>(null);
  const colorImageUrl = useSignal<string | null>(null); // overrides catalogItem.image_url for a specific color
  const partCount = useSignal<number | null>(null);
  const storeItems = useSignal<StoreItem[] | null>(null);
  const storeItemId = useSignal<number | null>(null);

  /** Fields every marketplace response refreshes. */
  function applyPage(json: Record<string, unknown>) {
    marketplaceItems.value = (json.list as MarketplaceItem[]) ?? [];
    marketplaceTotalCount.value = (json.total_count as number) ?? null;
    marketplacePageSize.value = (json.pageSize as number) ?? 10;
    marketplaceError.value = (json.marketplaceError as string) ?? null;
    marketplaceStale.value = (json.marketplaceStale as boolean) ?? false;
    marketplaceStaleAt.value = (json.marketplaceStaleAt as string) ?? null;
  }

  function startLoading() {
    marketplaceLoading.value = true;
    marketplaceError.value = null;
    marketplaceStale.value = false;
    marketplaceStaleAt.value = null;
    marketplaceItems.value = null;
  }

  // Initial item lookup — fetches marketplace listings and item colors together.
  async function fetchMarketplace() {
    const id = itemId.value.trim();
    if (!id) return;
    const previousColorId = selectedColorId.value;
    startLoading();
    storeLoading.value = true;
    itemColors.value = [];
    selectedColorId.value = null;
    catalogItem.value = null;
    colorImageUrl.value = null;
    partCount.value = null;
    storeItems.value = null;
    storeItemId.value = null;
    marketplacePage.value = 1;
    marketplaceTotalCount.value = null;
    try {
      const url = `/api/marketplace?itemid=${encodeURIComponent(id)}&itemtype=${encodeURIComponent(
        itemType.value,
      )}&page=1`;
      const resp = await fetch(url);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
      applyPage(json);
      itemColors.value = json.colors ?? [];
      catalogItem.value = json.catalogItem ?? null;
      partCount.value = json.partCount ?? null;
      storeItems.value = json.storeItems ?? [];
      storeItemId.value = json.idItem ?? null;

      if (previousColorId !== null && itemColors.value.some((c) => c.color_id === previousColorId)) {
        selectedColorId.value = previousColorId;
        await refreshMarketplace(previousColorId);
      } else if (itemColors.value.length === 1 && itemColors.value[0].color_id !== 0) {
        const onlyColorId = itemColors.value[0].color_id;
        selectedColorId.value = onlyColorId;
        await refreshMarketplace(onlyColorId);
      }
    } catch (err) {
      marketplaceError.value = String(err);
    } finally {
      marketplaceLoading.value = false;
      storeLoading.value = false;
    }
  }

  // Re-fetches marketplace listings for a specific color. Skips the color/catalog lookup.
  async function refreshMarketplace(colorId: number | null) {
    const id = itemId.value.trim();
    if (!id) return;
    startLoading();
    storeLoading.value = true;
    storeItems.value = null;
    marketplacePage.value = 1;
    marketplaceTotalCount.value = null;
    // Selecting "All" restores the original catalog image immediately.
    if (colorId === null) colorImageUrl.value = null;
    try {
      const colorParam = colorId !== null ? String(colorId) : "all";
      const url = `/api/marketplace?itemid=${encodeURIComponent(id)}&itemtype=${encodeURIComponent(
        itemType.value,
      )}&colorid=${colorParam}&page=1`;
      const resp = await fetch(url);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
      applyPage(json);
      storeItems.value = json.storeItems ?? [];
      if (json.imageUrl) colorImageUrl.value = json.imageUrl;
    } catch (err) {
      marketplaceError.value = String(err);
    } finally {
      marketplaceLoading.value = false;
      storeLoading.value = false;
    }
  }

  async function fetchMarketplacePage(page: number) {
    const id = itemId.value.trim();
    if (!id) return;
    marketplaceLoading.value = true;
    marketplaceError.value = null;
    marketplaceStale.value = false;
    marketplaceStaleAt.value = null;
    try {
      const colorParam = selectedColorId.value !== null ? `&colorid=${selectedColorId.value}` : "&colorid=all";
      const url = `/api/marketplace?itemid=${encodeURIComponent(id)}&itemtype=${encodeURIComponent(
        itemType.value,
      )}${colorParam}&page=${page}&list_only=true`;
      const resp = await fetch(url);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
      applyPage(json);
      marketplacePage.value = page;
    } catch (err) {
      marketplaceError.value = String(err);
    } finally {
      marketplaceLoading.value = false;
    }
  }

  return {
    marketplaceItems,
    marketplaceLoading,
    storeLoading,
    marketplaceError,
    marketplaceStale,
    marketplaceStaleAt,
    marketplacePage,
    marketplaceTotalCount,
    marketplacePageSize,
    itemColors,
    selectedColorId,
    catalogItem,
    colorImageUrl,
    partCount,
    storeItems,
    storeItemId,
    fetchMarketplace,
    refreshMarketplace,
    fetchMarketplacePage,
  };
}
