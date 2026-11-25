import { afterEach, expect, test } from "vitest";
import { BricklinkClient } from "@/utils/bricklink.ts";

const client = new BricklinkClient({
  consumerKey: "key",
  consumerSecret: "secret",
  tokenValue: "token",
  tokenSecret: "token-secret",
});

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function envelope(code: number, data: unknown) {
  return Response.json({ meta: { code, message: "OK", description: "details" }, data });
}

test("BricklinkClient.get: returns the envelope data on meta code 200", async () => {
  globalThis.fetch = (async () => envelope(200, [{ order_id: 7 }])) as typeof fetch;
  const data = await client.get<{ order_id: number }[]>("/orders");
  expect(data).toEqual([{ order_id: 7 }]);
});

test("BricklinkClient.get: throws when the API envelope reports an error code", async () => {
  globalThis.fetch = (async () => envelope(403, null)) as typeof fetch;
  await expect(client.get("/orders")).rejects.toThrow("BrickLink API error 403: details");
});

test("BricklinkClient.get: throws on a non-2xx HTTP status", async () => {
  globalThis.fetch = (async () => new Response("server exploded", { status: 500 })) as typeof fetch;
  await expect(client.get("/orders")).rejects.toThrow("BrickLink HTTP 500: server exploded");
});

test("BricklinkClient.get: passes a timeout signal to fetch", async () => {
  let seenSignal: unknown;
  globalThis.fetch = (async (_url: unknown, init?: { signal?: unknown }) => {
    seenSignal = init?.signal;
    return envelope(200, []);
  }) as typeof fetch;
  await client.get("/orders");
  expect(seenSignal).toBeInstanceOf(AbortSignal);
});
