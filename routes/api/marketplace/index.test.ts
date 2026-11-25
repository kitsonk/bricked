import { afterEach, expect, test } from "vitest";
import { GET } from "@/routes/api/marketplace/index.ts";
import type { APIContext } from "astro";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function context(query: string): APIContext {
  return { url: new URL(`http://localhost/api/marketplace?${query}`) } as unknown as APIContext;
}

test("marketplace GET: rejects a request without itemid", async () => {
  const res = await GET(context(""));
  expect(res.status).toEqual(400);
  expect(await res.json()).toEqual({ error: "itemid is required" });
});

test("marketplace GET: returns listings resolved through the stubbed upstream", async () => {
  // Random per run so the shared test KV cache never serves a previous run.
  const itemid = `3001-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  globalThis.fetch = (async (url: unknown) => {
    const href = String(url);
    if (href.includes("searchproduct.ajax")) {
      return Response.json({
        returnCode: 0,
        result: {
          typeList: [{ type: "P", count: 1, items: [{ idItem: 12345, strItemName: "Test Part" }] }],
          nCustomItemCnt: 0,
        },
      });
    }
    if (href.includes("catalogifs.ajax")) {
      return Response.json({ list: [{ seller: "someone", price: "0.11" }], total_count: 1 });
    }
    return new Response("unexpected url", { status: 500 });
  }) as typeof fetch;

  const res = await GET(context(`itemid=${itemid}&itemtype=P`));
  expect(res.status).toEqual(200);
  const body = await res.json();
  expect(body.idItem).toEqual(12345);
  expect(body.total_count).toEqual(1);
  expect(body.colors).toEqual([]);
  expect(body.catalogItem).toEqual(null);
});

test("marketplace GET: upstream failure still returns a response shape with total_count 0", async () => {
  const itemid = `3002-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  globalThis.fetch = (async (url: unknown) => {
    const href = String(url);
    if (href.includes("searchproduct.ajax")) {
      return Response.json({
        returnCode: 0,
        result: {
          typeList: [{ type: "P", count: 1, items: [{ idItem: 67890, strItemName: "Test Part" }] }],
          nCustomItemCnt: 0,
        },
      });
    }
    return new Response("upstream down", { status: 500 });
  }) as typeof fetch;

  const res = await GET(context(`itemid=${itemid}&itemtype=P`));
  expect(res.status).toEqual(200);
  const body = await res.json();
  expect(body.total_count).toEqual(0);
  expect(body.marketplaceError).toContain("Upstream HTTP 500");
});
