import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-sqlite";
import type { NodeSQLiteDatabase } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";
import { importLegacyKv } from "@/utils/db/legacyKv.ts";
import { banCounters, bans, cache } from "@/utils/db/schema.ts";

export type AppDb = NodeSQLiteDatabase & { $client: DatabaseSync };

export function resolveDbPath(): string {
  return process.env.DB_PATH?.trim() || process.env.KV_PATH?.trim() || "kv.sqlite3";
}

let _db: AppDb | null = null;

function pruneExpiredTables(database: AppDb): void {
  const now = Date.now();
  database.delete(cache).where(lte(cache.expiresAt, now)).run();
  database.delete(bans).where(lte(bans.expiresAt, now)).run();
  database.delete(banCounters).where(lte(banCounters.expiresAt, now)).run();
}

export function pruneExpired(): void {
  pruneExpiredTables(db());
}

export function db(): AppDb {
  if (!_db) {
    const client = new DatabaseSync(resolveDbPath());
    client.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    const database = drizzle({ client }) as AppDb;
    migrate(database, { migrationsFolder: resolve(process.cwd(), "drizzle") });
    importLegacyKv(database, client);
    pruneExpiredTables(database);
    _db = database;
  }
  return _db;
}
