import { deserialize } from "node:v8";
import type { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import type { AppDb } from "@/utils/db.ts";
import {
  banCounters,
  bans,
  cache,
  colors,
  customers,
  driveThruRules,
  driveThruSent,
  driveThruTemplates,
  notifications,
  orderCache,
  orderShippingOverrides,
  packageTypes,
  settings,
  shipListAddresses,
  shippingMethodEnrichments,
} from "@/utils/db/schema.ts";
import type {
  AusPostAddress,
  BLColor,
  BLOrderSummary,
  Customer,
  DriveThruSentRecord,
  DriveThruTemplate,
  LocalShippingOverride,
  PackageType,
  ShippingMethodEnrichment,
  StoredNotification,
  TemplateRule,
} from "@/utils/types.ts";

type KeyPart = string | number | bigint | boolean | Uint8Array;

const LEGACY_TABLES = ["kv", "queue", "queue_running", "migration_state", "data_version"] as const;

const MAPPED_PREFIXES: Record<string, true> = {
  notifications: true,
  drive_thru_templates: true,
  drive_thru_rules: true,
  drive_thru_sent: true,
  shipping_methods_cache: true,
  sender_address: true,
  pricing_settings: true,
  crm_meta: true,
  colors_meta: true,
  crm_buyer_index: true,
  drive_thru_default_template: true,
  shipping_method_enrichment: true,
  package_type: true,
  ship_list_address: true,
  order_cache: true,
  color: true,
  crm_customer: true,
  order_shipping_override: true,
  marketplace_cache: true,
  price_guide_cache: true,
  bricklink_item_search: true,
  store_items_cache: true,
  order_message_count_cache: true,
  banlist: true,
  banlist_counter: true,
};

const decoder = new TextDecoder();

function flipBytes(bytes: Uint8Array, start = 0): void {
  for (let i = start; i < bytes.length; i++) bytes[i] = 0xff - bytes[i];
}

export function unpackKey(bytes: Uint8Array): KeyPart[] {
  const result: KeyPart[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    const typecode = bytes[pos++];
    if (typecode === 1 || typecode === 2) {
      const part: number[] = [];
      while (pos < bytes.length) {
        const byte = bytes[pos++];
        if (byte === 0 && bytes[pos] === 0xff) {
          pos++;
        } else if (byte === 0) {
          break;
        }
        part.push(byte);
      }
      const decoded = new Uint8Array(part);
      result.push(typecode === 2 ? decoder.decode(decoded) : decoded);
    } else if (typecode >= 11 && typecode <= 29) {
      const negative = typecode < 20;
      if (typecode === 11 || typecode === 29) {
        const lengthByte = bytes[pos++];
        if (lengthByte === undefined) throw new Error("Truncated integer key part");
        const numBytes = negative ? 0xff - lengthByte : lengthByte;
        let value = 0n;
        for (let i = 0; i < numBytes; i++) {
          let byte = bytes[pos++];
          if (byte === undefined) throw new Error("Truncated integer key part");
          if (negative) byte = 0xff - byte;
          value += BigInt(byte) << BigInt((numBytes - i - 1) * 8);
        }
        result.push(negative ? -value : value);
      } else {
        const numBytes = Math.abs(typecode - 20);
        let value = 0n;
        for (let i = 0; i < numBytes; i++) {
          let byte = bytes[pos++];
          if (byte === undefined) throw new Error("Truncated integer key part");
          if (negative) byte = 0xff - byte;
          value += BigInt(byte) << BigInt((numBytes - i - 1) * 8);
        }
        result.push(negative ? -value : value);
      }
    } else if (typecode === 33) {
      if (pos + 8 > bytes.length) throw new Error("Truncated floating-point key part");
      const sub = new Uint8Array(bytes.slice(pos, pos + 8));
      const negative = sub[0] < 128;
      if (negative) flipBytes(sub);
      const num = -new DataView(sub.buffer).getFloat64(0, false);
      pos += 8;
      result.push(negative ? -num : num);
    } else if (typecode === 38) {
      result.push(false);
    } else if (typecode === 39) {
      result.push(true);
    } else {
      throw new Error(`Unsupported typecode: ${typecode}`);
    }
  }
  return result;
}

export function decodeLegacyValue(bytes: Uint8Array, encoding: number): unknown {
  if (encoding === 1) return deserialize(bytes);
  throw new Error(`Unsupported legacy value encoding: ${encoding}`);
}

function toNumber(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`Invalid numeric key part: ${String(value)}`);
  return number;
}

function cacheKey(parts: KeyPart[], start: number, end: number): string {
  return parts
    .slice(start, end + 1)
    .map(String)
    .join(":");
}

interface LegacyRow {
  k: Uint8Array;
  v: Uint8Array;
  v_encoding: number;
  expiration_ms: number;
}

export function importLegacyKv(database: AppDb, client: DatabaseSync): void {
  const existing = client
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${LEGACY_TABLES.map(() => "?").join(", ")})`,
    )
    .all(...LEGACY_TABLES) as { name: string }[];
  if (existing.length === 0) return;

  const hasKv = existing.some((row) => row.name === "kv");
  if (!hasKv) return;
  const rows = client.prepare("SELECT k, v, v_encoding, expiration_ms FROM kv").all() as unknown as LegacyRow[];

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  const failedByPrefix = new Map<string, number>();
  const recordFailure = (prefix: string) => {
    failed++;
    failedByPrefix.set(prefix, (failedByPrefix.get(prefix) ?? 0) + 1);
  };
  const now = Date.now();

  database.transaction(
    (tx) => {
      for (const row of rows) {
        let parts: KeyPart[];
        try {
          parts = unpackKey(row.k);
        } catch {
          recordFailure("decode");
          continue;
        }
        const prefix = String(parts[0]);
        if (prefix === "__logtape__") {
          skipped++;
          continue;
        }
        if (row.expiration_ms > 0 && row.expiration_ms <= now) {
          skipped++;
          continue;
        }
        if (!MAPPED_PREFIXES[prefix]) {
          skipped++;
          continue;
        }

        let value: unknown;
        try {
          value = decodeLegacyValue(row.v, row.v_encoding);
        } catch {
          recordFailure(prefix);
          continue;
        }

        try {
          switch (prefix) {
            case "notifications": {
              const v = value as StoredNotification;
              tx.insert(notifications)
                .values({
                  id: typeof v.id === "string" ? v.id : String(parts[1]),
                  resourceId: v.resource_id,
                  resourceType: v.resource_type,
                  notificationType: v.notification_type,
                  receivedAt: v.receivedAt,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "drive_thru_templates": {
              const v = value as DriveThruTemplate;
              tx.insert(driveThruTemplates).values(v).onConflictDoNothing().run();
              break;
            }
            case "drive_thru_rules": {
              const v = value as TemplateRule;
              tx.insert(driveThruRules).values(v).onConflictDoNothing().run();
              break;
            }
            case "drive_thru_sent": {
              const v = value as DriveThruSentRecord;
              tx.insert(driveThruSent)
                .values({
                  orderId: toNumber(v.orderId ?? parts[1]),
                  templateId: v.templateId,
                  templateName: v.templateName,
                  sentAt: v.sentAt,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "shipping_methods_cache":
            case "sender_address":
            case "pricing_settings":
            case "crm_meta":
            case "colors_meta":
            case "crm_buyer_index":
            case "drive_thru_default_template": {
              tx.insert(settings).values({ key: prefix, value }).onConflictDoNothing().run();
              break;
            }
            case "shipping_method_enrichment": {
              const v = value as ShippingMethodEnrichment & { methodId?: number };
              tx.insert(shippingMethodEnrichments)
                .values({
                  methodId: toNumber(v.methodId ?? parts[1]),
                  hasTracking: v.hasTracking,
                  printLabel: v.printLabel,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "package_type": {
              const v = value as PackageType;
              tx.insert(packageTypes).values(v).onConflictDoNothing().run();
              break;
            }
            case "ship_list_address": {
              const v = value as AusPostAddress;
              tx.insert(shipListAddresses)
                .values({
                  orderId: toNumber(parts[1]),
                  recipientName: v.recipientName,
                  addressLine1: v.addressLine1,
                  addressLine2: v.addressLine2,
                  addressLine3: v.addressLine3,
                  suburb: v.suburb,
                  state: v.state,
                  postcode: v.postcode,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "order_cache": {
              const v = value as BLOrderSummary;
              tx.insert(orderCache)
                .values({
                  orderId: v.order_id,
                  dateOrdered: v.date_ordered,
                  sellerName: v.seller_name,
                  storeName: v.store_name,
                  buyerName: v.buyer_name,
                  totalCount: v.total_count,
                  uniqueCount: v.unique_count,
                  status: v.status,
                  payment: v.payment,
                  cost: v.cost,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "color": {
              const v = value as BLColor;
              tx.insert(colors)
                .values({
                  colorId: v.color_id,
                  colorName: v.color_name,
                  colorCode: v.color_code,
                  colorType: v.color_type,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "crm_customer": {
              const v = value as Customer;
              tx.insert(customers).values(v).onConflictDoNothing().run();
              break;
            }
            case "order_shipping_override": {
              const v = value as LocalShippingOverride;
              tx.insert(orderShippingOverrides)
                .values({
                  orderId: toNumber(parts[1]),
                  methodId: v.methodId,
                  methodName: v.methodName,
                  updatedAt: v.updatedAt,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "marketplace_cache": {
              let cacheValue = value;
              let savedAt: string | null = null;
              if (
                typeof value === "object" &&
                value !== null &&
                "data" in value &&
                "savedAt" in value &&
                typeof value.savedAt === "string"
              ) {
                cacheValue = value.data;
                savedAt = value.savedAt;
              }
              tx.insert(cache)
                .values({
                  namespace: "marketplace_cache",
                  key: cacheKey(parts, 1, 4),
                  value: cacheValue,
                  savedAt,
                  expiresAt: row.expiration_ms > 0 ? row.expiration_ms : null,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "price_guide_cache": {
              if (
                typeof value !== "object" ||
                value === null ||
                !("savedAt" in value) ||
                typeof value.savedAt !== "string"
              ) {
                skipped++;
                continue;
              }
              tx.insert(cache)
                .values({
                  namespace: "price_guide_cache",
                  key: cacheKey(parts, 1, 7),
                  value: "guide" in value ? value.guide : null,
                  savedAt: value.savedAt,
                  expiresAt: row.expiration_ms > 0 ? row.expiration_ms : null,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "bricklink_item_search": {
              tx.insert(cache)
                .values({
                  namespace: "bricklink_item_search",
                  key: String(parts[1]),
                  value,
                  expiresAt: null,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "store_items_cache": {
              if (!(row.expiration_ms > now)) {
                skipped++;
                continue;
              }
              tx.insert(cache)
                .values({
                  namespace: "store_items_cache",
                  key: cacheKey(parts, 1, 3),
                  value,
                  expiresAt: row.expiration_ms,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "order_message_count_cache": {
              if (!(row.expiration_ms > now)) {
                skipped++;
                continue;
              }
              tx.insert(cache)
                .values({
                  namespace: "order_message_count_cache",
                  key: cacheKey(parts, 1, 1),
                  value,
                  expiresAt: row.expiration_ms,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "banlist": {
              if (!(row.expiration_ms > now)) {
                skipped++;
                continue;
              }
              tx.insert(bans)
                .values({ ip: String(parts[1]), expiresAt: row.expiration_ms })
                .onConflictDoNothing()
                .run();
              break;
            }
            case "banlist_counter": {
              if (!(row.expiration_ms > now)) {
                skipped++;
                continue;
              }
              const v = value as { count: number; windowStart: number };
              tx.insert(banCounters)
                .values({
                  ip: String(parts[1]),
                  count: v.count,
                  windowStart: v.windowStart,
                  expiresAt: row.expiration_ms,
                })
                .onConflictDoNothing()
                .run();
              break;
            }
            default:
              recordFailure(prefix);
              continue;
          }
          imported++;
        } catch {
          recordFailure(prefix);
        }
      }

      if (failed === 0) {
        for (const table of LEGACY_TABLES) {
          tx.run(sql.raw(`DROP TABLE IF EXISTS ${table}`));
        }
      }
    },
    { behavior: "immediate" },
  );

  console.info(
    `[db] legacy KV import: ${imported} imported, ${skipped} skipped, ${failed} failed; ${
      failed === 0 ? "legacy tables dropped" : "legacy tables kept for retry"
    }`,
  );
  if (failed > 0) {
    const detail = [...failedByPrefix].map(([prefix, count]) => `${prefix}=${count}`).join(", ");
    console.warn(`[db] legacy KV import failures by prefix: ${detail}`);
  }
}
