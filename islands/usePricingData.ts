import { useSignal, type Signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { PricingAnalysisResponse } from "@/routes/api/pricing/index.ts";

export type ItemType = "P" | "S" | "M";
export type Condition = "N" | "U";

/**
 * Pricing analysis data fetching for the pricing island: colour lookup for
 * the typed item, the full analysis request, and the suggestion accept/nudge
 * interactions. Form state and rendering stay in the component.
 */
export function usePricingData(
  itemType: Signal<ItemType>,
  itemNo: Signal<string>,
  colorId: Signal<number | null>,
  ownQty: Signal<string>,
  condition: Signal<Condition>,
) {
  const colors = useSignal<{ color_id: number; color_name: string }[]>([]);
  const loading = useSignal(false);
  const error = useSignal<string | null>(null);
  const result = useSignal<PricingAnalysisResponse | null>(null);

  const priceInput = useSignal("");
  const copied = useSignal(false);
  const colorRequestSeq = useRef(0);

  // Populate the colour selector for the item currently typed in.
  useEffect(() => {
    const no = itemNo.value.trim();
    if (!no) {
      colors.value = [];
      return;
    }
    const timer = setTimeout(async () => {
      const requestId = ++colorRequestSeq.current;
      const params = new URLSearchParams({ itemno: no, itemtype: itemType.value, colors_only: "1" });
      try {
        const resp = await fetch(`/api/pricing?${params}`);
        const json = await resp.json();
        if (requestId !== colorRequestSeq.current) return;
        const list: { color_id: number; color_name: string }[] = resp.ok ? (json.colors ?? []) : [];
        colors.value = list;
        if (colorId.value !== null && !list.some((color) => color.color_id === colorId.value)) {
          colorId.value = null;
        }
      } catch {
        if (requestId === colorRequestSeq.current) colors.value = [];
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [itemType.value, itemNo.value]);

  async function analyze(e: Event) {
    e.preventDefault();
    const qty = Number.parseInt(ownQty.value, 10);
    if (!Number.isInteger(qty) || qty < 1) {
      error.value = "Enter a quantity of at least 1.";
      return;
    }
    loading.value = true;
    error.value = null;
    copied.value = false;

    const params = new URLSearchParams({
      itemno: itemNo.value.trim(),
      itemtype: itemType.value,
      qty: String(qty),
      cond: condition.value,
    });
    if (colorId.value !== null) params.set("color", String(colorId.value));

    try {
      const resp = await fetch(`/api/pricing?${params}`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
      result.value = json as PricingAnalysisResponse;
      priceInput.value = json.suggestion ? json.suggestion.price.toFixed(2) : "";
    } catch (err) {
      result.value = null;
      error.value = err instanceof Error ? err.message : String(err);
    } finally {
      loading.value = false;
    }
  }

  function nudge(delta: number) {
    const current = Number.parseFloat(priceInput.value);
    const next = (Number.isFinite(current) ? current : 0) + delta;
    priceInput.value = Math.max(0.01, Math.round(next * 100) / 100).toFixed(2);
  }

  async function accept() {
    const value = Number.parseFloat(priceInput.value);
    if (!Number.isFinite(value)) return;
    try {
      await navigator.clipboard.writeText(value.toFixed(2));
      copied.value = true;
      setTimeout(() => (copied.value = false), 2000);
    } catch {
      error.value = "Clipboard access was denied — copy the price manually.";
    }
  }

  return {
    colors,
    loading,
    error,
    result,
    priceInput,
    copied,
    analyze,
    nudge,
    accept,
  };
}
