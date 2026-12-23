import type { APIContext } from "astro";
import { parse } from "@libs/xml";
import { getColor } from "@/utils/db/catalog.ts";
import type { ImportedItem, ImportedItemCondition, ImportedItemType } from "@/utils/types.ts";

/** Refuse pathologically large uploads before buffering them into memory. */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

/**
 * Read the request body with a hard cap: abort once more than
 * MAX_UPLOAD_BYTES arrive, instead of buffering the whole body first
 * (which is what request.text() would do).
 */
async function readBodyCapped(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_UPLOAD_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

export async function POST({ request }: APIContext): Promise<Response> {
  let text: string | null;
  try {
    text = await readBodyCapped(request);
  } catch {
    return Response.json({ error: "Could not read request body" }, { status: 400 });
  }
  if (text === null) {
    return Response.json({ error: "Request exceeds the 100 MB upload limit" }, { status: 413 });
  }
  if (!text.trim()) {
    return Response.json({ error: "Empty body" }, { status: 400 });
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = parse(text) as Record<string, unknown>;
  } catch (err) {
    return Response.json({ error: `Failed to parse XML: ${String(err)}` }, { status: 422 });
  }
  const inventory = parsed?.INVENTORY as Record<string, unknown> | undefined;
  const rawItems = inventory?.ITEM;
  const itemArray: Record<string, unknown>[] = Array.isArray(rawItems)
    ? rawItems
    : rawItems != null
      ? [rawItems as Record<string, unknown>]
      : [];
  const items: ImportedItem[] = await Promise.all(
    itemArray.map(async (item) => {
      const colorNum = Number(item.COLOR ?? 0);
      const color = colorNum !== 0 ? await getColor(colorNum) : null;
      return {
        ITEMTYPE: String(item.ITEMTYPE ?? "P") as ImportedItemType,
        ITEMID: String(item.ITEMID ?? ""),
        ...(colorNum !== 0 && { COLOR: colorNum }),
        ...(color && { COLOR_NAME: color.color_name }),
        PRICE: parseFloat(parseFloat(String(item.PRICE ?? "0")).toFixed(2)),
        QTY: parseInt(String(item.QTY ?? "1"), 10),
        CONDITION: String(item.CONDITION ?? "N") as ImportedItemCondition,
        DESCRIPTION: String(item.DESCRIPTION ?? ""),
        REMARKS: String(item.REMARKS ?? ""),
      };
    }),
  );
  return Response.json({ items });
}
