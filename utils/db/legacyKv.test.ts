import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { serialize } from "node:v8";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";
import { expect, test } from "vitest";
import type { AppDb } from "@/utils/db.ts";
import { importLegacyKv, unpackKey } from "@/utils/db/legacyKv.ts";
import { cache, settings } from "@/utils/db/schema.ts";

const encoder = new TextEncoder();

function keyString(part: string): number[] {
  return [2, ...encoder.encode(part), 0];
}

function keyNumber(part: number): number[] {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, -Math.abs(part), false);
  if (part < 0) {
    for (let i = 0; i < bytes.length; i++) bytes[i] = 0xff - bytes[i];
  }
  return [33, ...bytes];
}

function encodeKey(parts: Array<string | number>): Uint8Array {
  return new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? keyString(part) : keyNumber(part))));
}

function openTempDb() {
  const dir = mkdtempSync(resolve(tmpdir(), "bricked-legacy-"));
  const client = new DatabaseSync(resolve(dir, "kv.sqlite3"));
  const database = drizzle({ client }) as AppDb;
  migrate(database, { migrationsFolder: resolve(process.cwd(), "drizzle") });
  client.exec(
    "CREATE TABLE kv (k blob primary key, v blob not null, v_encoding integer not null, version integer not null, seq integer not null default 0, expiration_ms integer not null default -1) WITHOUT ROWID",
  );
  const insert = client.prepare("INSERT INTO kv (k, v, v_encoding, version, expiration_ms) VALUES (?, ?, ?, 1, ?)");
  return {
    client,
    database,
    insert: (key: Uint8Array, value: Uint8Array, encoding: number, expirationMs = -1) =>
      insert.run(key, value, encoding, expirationMs),
    close: () => {
      client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("unpackKey: decodes legacy string, number, and integer key parts", () => {
  const key = new Uint8Array([
    ...keyString("marketplace_cache"),
    ...keyNumber(123),
    ...keyString("all"),
    ...keyNumber(2),
    ...keyString("AU"),
    20,
    21,
    42,
    19,
    0xff - 42,
  ]);

  expect(unpackKey(key)).toEqual(["marketplace_cache", 123, "all", 2, "AU", 0n, 42n, -42n]);
});

test("legacy import: imports rows, keeps price-guide expiry, and drops source tables on success", () => {
  const tmp = openTempDb();
  try {
    const expiresAt = Date.now() + 600_000;
    tmp.insert(encodeKey(["drive_thru_default_template"]), serialize("tpl-2"), 1);
    tmp.insert(
      encodeKey(["price_guide_cache", "P", "3001", "all", "U", "stock", "AU", "AUD"]),
      serialize({ guide: {}, savedAt: "2026-01-01T00:00:00.000Z" }),
      1,
      expiresAt,
    );

    importLegacyKv(tmp.database, tmp.client);

    expect(
      tmp.database.select().from(settings).where(eq(settings.key, "drive_thru_default_template")).get()?.value,
    ).toEqual("tpl-2");
    const cached = tmp.database.select().from(cache).where(eq(cache.key, "P:3001:all:U:stock:AU:AUD")).get();
    expect(cached?.expiresAt).toEqual(expiresAt);
    expect(
      tmp.client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kv'").get(),
    ).toBeUndefined();
  } finally {
    tmp.close();
  }
});

test("legacy import: keeps source tables when a mapped row fails", () => {
  const tmp = openTempDb();
  try {
    tmp.insert(encodeKey(["drive_thru_default_template"]), serialize("tpl-1"), 1);
    tmp.insert(encodeKey(["sender_address"]), new Uint8Array([1, 2, 3]), 2);

    importLegacyKv(tmp.database, tmp.client);

    expect(
      tmp.database.select().from(settings).where(eq(settings.key, "drive_thru_default_template")).get()?.value,
    ).toEqual("tpl-1");
    expect(
      tmp.client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kv'").get(),
    ).toBeDefined();
  } finally {
    tmp.close();
  }
});
