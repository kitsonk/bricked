import { eq, gt } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { customers, orderCache } from "@/utils/db/schema.ts";
import { getSetting, setSetting } from "@/utils/db/settings.ts";
import type { BLOrderSummary, CrmMeta, Customer } from "@/utils/types.ts";

/** Per-buyer aggregate produced by the CRM refresh (Customer minus identity/timestamp). */
export interface CustomerAggregate {
  orderCount: number;
  firstOrderDate: string;
  lastOrderDate: string;
  totalsByCurrency: Record<string, number>;
}

export interface CustomerPage {
  customers: Customer[];
  /** Opaque cursor for the next page, or null if this is the last page. */
  nextCursor: string | null;
}

export async function saveCustomer(customer: Customer): Promise<void> {
  db()
    .insert(customers)
    .values(customer)
    .onConflictDoUpdate({
      target: customers.buyerName,
      set: {
        orderCount: customer.orderCount,
        firstOrderDate: customer.firstOrderDate,
        lastOrderDate: customer.lastOrderDate,
        totalsByCurrency: customer.totalsByCurrency,
        updatedAt: customer.updatedAt,
      },
    })
    .run();
}

export async function getCustomer(buyerName: string): Promise<Customer | null> {
  const row = db().select().from(customers).where(eq(customers.buyerName, buyerName)).get();
  return row ?? null;
}

export async function deleteCustomer(buyerName: string): Promise<void> {
  db().delete(customers).where(eq(customers.buyerName, buyerName)).run();
}

/** Return every saved customer record (unbounded, like listCachedOrders). */
export async function listAllCustomers(): Promise<Customer[]> {
  return db().select().from(customers).all();
}

export async function listCustomers(limit = 20, cursor?: string): Promise<CustomerPage> {
  const rows = db()
    .select()
    .from(customers)
    .where(cursor ? gt(customers.buyerName, cursor) : undefined)
    .orderBy(customers.buyerName)
    .limit(limit + 1)
    .all();
  const page = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? (page[page.length - 1]?.buyerName ?? null) : null;
  return { customers: page, nextCursor };
}

/**
 * Persist a BrickLink order summary to the local cache.
 * Only call this for non-PURGED orders — callers are responsible for the guard.
 */
export async function saveOrderCache(order: BLOrderSummary): Promise<void> {
  const updates = {
    dateOrdered: order.date_ordered,
    sellerName: order.seller_name,
    storeName: order.store_name,
    buyerName: order.buyer_name,
    totalCount: order.total_count,
    uniqueCount: order.unique_count,
    status: order.status,
    payment: order.payment,
    cost: order.cost,
  };
  db()
    .insert(orderCache)
    .values({ orderId: order.order_id, ...updates })
    .onConflictDoUpdate({ target: orderCache.orderId, set: updates })
    .run();
}

/** Return every order summary stored in the local cache. */
export async function listCachedOrders(): Promise<BLOrderSummary[]> {
  return db()
    .select()
    .from(orderCache)
    .all()
    .map((row) => ({
      order_id: row.orderId,
      date_ordered: row.dateOrdered,
      seller_name: row.sellerName,
      store_name: row.storeName,
      buyer_name: row.buyerName,
      total_count: row.totalCount,
      unique_count: row.uniqueCount,
      status: row.status,
      payment: row.payment,
      cost: row.cost,
    }));
}

/** Return all cached orders for a specific buyer, sorted newest first. */
export async function listCachedOrdersByBuyer(buyerName: string): Promise<BLOrderSummary[]> {
  const all = await listCachedOrders();
  return all.filter((o) => o.buyer_name === buyerName).sort((a, b) => b.date_ordered.localeCompare(a.date_ordered));
}

/** Persist the sorted list of all known buyer names for use in filter UIs. */
export async function saveBuyerIndex(buyers: string[]): Promise<void> {
  await setSetting(
    "crm_buyer_index",
    [...buyers].sort((a, b) => a.localeCompare(b)),
  );
}

/** Return the sorted list of all known buyer names, or an empty array if not yet built. */
export async function getBuyerIndex(): Promise<string[]> {
  return (await getSetting<string[]>("crm_buyer_index")) ?? [];
}

export async function getCrmMeta(): Promise<CrmMeta | null> {
  return await getSetting<CrmMeta>("crm_meta");
}

export async function saveCrmMeta(meta: CrmMeta): Promise<void> {
  await setSetting("crm_meta", meta);
}
