import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db, pruneExpired } from "@/utils/db.ts";
import { getStoreItemsCache, saveStoreItemsCache } from "@/utils/db/cache.ts";
import { cache } from "@/utils/db/schema.ts";

test("cache: store items cache returns null once expired", async () => {
  const itemNo = `expiry-${Date.now()}-${Math.floor(Math.random() * 1_000_000_000)}`;
  await saveStoreItemsCache("S", itemNo, null, [1]);
  expect(await getStoreItemsCache("S", itemNo, null)).toEqual([1]);

  db()
    .update(cache)
    .set({ expiresAt: Date.now() - 1000 })
    .where(and(eq(cache.namespace, "store_items_cache"), eq(cache.key, `S:${itemNo.toLowerCase()}:all`)))
    .run();

  expect(await getStoreItemsCache("S", itemNo, null)).toEqual(null);

  pruneExpired();
  expect(
    db()
      .select()
      .from(cache)
      .where(and(eq(cache.namespace, "store_items_cache"), eq(cache.key, `S:${itemNo.toLowerCase()}:all`)))
      .get(),
  ).toBeUndefined();
});
