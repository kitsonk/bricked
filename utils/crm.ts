import { BricklinkClient } from "@/utils/bricklink.ts";
import { getCredentials } from "@/utils/credentials.ts";
import {
  deleteCustomer,
  listAllCustomers,
  listCachedOrders,
  saveBuyerIndex,
  saveCrmMeta,
  saveCustomer,
  saveOrderCache,
  type CustomerAggregate,
} from "@/utils/db/customers.ts";
import { FILED_STATUSES } from "@/utils/types.ts";
import type { BLOrderSummary } from "@/utils/types.ts";
import { getLogger } from "@/utils/log.ts";

const logger = getLogger(["bricked", "crm"]);

const COMPLETED_STATUSES = new Set(["SHIPPED", "RECEIVED", "COMPLETED", "PURGED"]);

/**
 * Fold cached orders into per-buyer aggregates. Orders with a non-numeric
 * grand_total are skipped: a single NaN would poison the buyer's total
 * forever, since NaN + anything stays NaN.
 */
export function aggregateCustomers(orders: BLOrderSummary[]): Map<string, CustomerAggregate> {
  const customerMap = new Map<string, CustomerAggregate>();

  for (const order of orders) {
    if (!COMPLETED_STATUSES.has(order.status)) continue;

    const total = parseFloat(order.cost.grand_total);
    if (!Number.isFinite(total)) continue;

    const existing = customerMap.get(order.buyer_name);
    const currency = order.cost.currency_code;

    if (!existing) {
      customerMap.set(order.buyer_name, {
        orderCount: 1,
        firstOrderDate: order.date_ordered,
        lastOrderDate: order.date_ordered,
        totalsByCurrency: { [currency]: total },
      });
    } else {
      existing.orderCount++;
      if (order.date_ordered < existing.firstOrderDate) {
        existing.firstOrderDate = order.date_ordered;
      }
      if (order.date_ordered > existing.lastOrderDate) {
        existing.lastOrderDate = order.date_ordered;
      }
      existing.totalsByCurrency[currency] = (existing.totalsByCurrency[currency] ?? 0) + total;
    }
  }

  return customerMap;
}

/** Run async writes in parallel batches: fast refreshes without unbounded concurrency. */
async function writeInBatches<T>(items: T[], write: (item: T) => Promise<unknown>): Promise<void> {
  const BATCH = 50;
  for (let i = 0; i < items.length; i += BATCH) {
    await Promise.all(items.slice(i, i + BATCH).map(write));
  }
}

/**
 * Persist the aggregates, then delete saved customers that are no longer in
 * the map (e.g. their orders left the cache), so the customer list cannot
 * fill with stale buyers. Saves run first, so a crash cannot empty the list.
 */
export async function syncCustomers(customerMap: Map<string, CustomerAggregate>): Promise<void> {
  const now = new Date().toISOString();
  await writeInBatches([...customerMap], ([buyerName, data]) => saveCustomer({ buyerName, ...data, updatedAt: now }));

  const stale = (await listAllCustomers()).filter((saved) => !customerMap.has(saved.buyerName));
  await writeInBatches(stale, (saved) => deleteCustomer(saved.buyerName));
  logger.debug`CRM sync: ${customerMap.size} customer(s) saved, ${stale.length} stale removed`;
}

/**
 * Two-phase CRM refresh:
 *
 * Phase 1 — sync the local order cache from BrickLink.
 *   Fetches all inbound orders and writes each one to KV, except for orders
 *   with status PURGED (BrickLink degrades the order data before removing it;
 *   we preserve our last known-good copy instead).
 *
 * Phase 2 — rebuild customer aggregates from the full local cache.
 *   Because the cache retains orders that BrickLink has since purged, the
 *   customer view reflects the complete order history, not just the 6-month
 *   window the API exposes.
 */
export async function buildCrm(): Promise<void> {
  const creds = getCredentials();
  if (!creds) throw new Error("No BrickLink credentials configured");

  logger.info`CRM refresh started`;
  const client = new BricklinkClient(creds);

  // ── Phase 1: fetch from BrickLink and update the order cache ─────────────

  const [unfiledOrders, filedOrders] = await Promise.all([
    client.getOrders("in", false),
    client.getOrders("in", true, FILED_STATUSES),
  ]);

  const apiOrders = [...unfiledOrders, ...filedOrders];
  logger.debug`CRM phase 1: ${apiOrders.length} order(s) fetched from API`;

  // PURGED orders have degraded data — keep the cached version intact.
  const cacheable = apiOrders.filter((order) => order.status !== "PURGED");
  await writeInBatches(cacheable, (order) => saveOrderCache(order));
  logger.debug`CRM phase 1: ${cacheable.length} order(s) written to cache`;

  // ── Phase 2: aggregate customer records from the full local cache ─────────

  const cachedOrders = await listCachedOrders();
  logger.debug`CRM phase 2: ${cachedOrders.length} order(s) in local cache`;

  const customerMap = aggregateCustomers(cachedOrders);
  logger.debug`CRM phase 2: ${customerMap.size} unique customer(s) computed`;

  await syncCustomers(customerMap);

  const now = new Date().toISOString();
  await saveBuyerIndex([...customerMap.keys()]);
  await saveCrmMeta({ lastRefreshedAt: now });
  logger.info`CRM refresh complete: ${customerMap.size} customer(s) saved`;
}
