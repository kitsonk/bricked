import { expect, test } from "vitest";
import { aggregateCustomers, syncCustomers } from "@/utils/crm.ts";
import { getCustomer, saveCustomer } from "@/utils/db/customers.ts";
import type { BLOrderSummary } from "@/utils/types.ts";

// Random per run so the shared test KV file never carries state between runs.
const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

function order(buyer: string, grandTotal: string, status: BLOrderSummary["status"] = "COMPLETED"): BLOrderSummary {
  return {
    order_id: 1,
    date_ordered: "2026-01-01T00:00:00.000Z",
    seller_name: "seller",
    store_name: "store",
    buyer_name: buyer,
    total_count: 1,
    unique_count: 1,
    status,
    payment: { method: "", status: "", date_paid: "", currency_code: "" },
    cost: { currency_code: "AUD", subtotal: "0.0000", grand_total: grandTotal },
  };
}

test("aggregateCustomers: an order with a non-numeric total does not poison the buyer's total", () => {
  const map = aggregateCustomers([order("alice", "10.0000"), order("alice", "not-a-number"), order("alice", "5.5000")]);
  // The bad order is skipped entirely; the good orders still sum correctly.
  expect(map.get("alice")).toEqual({
    orderCount: 2,
    firstOrderDate: "2026-01-01T00:00:00.000Z",
    lastOrderDate: "2026-01-01T00:00:00.000Z",
    totalsByCurrency: { AUD: 15.5 },
  });
});

test("aggregateCustomers: a buyer whose only order has a bad total is absent, never NaN", () => {
  const map = aggregateCustomers([order("bob", "garbage")]);
  expect(map.has("bob")).toEqual(false);
});

test("aggregateCustomers: non-completed statuses are ignored", () => {
  const map = aggregateCustomers([order("carol", "9.0000", "PENDING")]);
  expect(map.has("carol")).toEqual(false);
});

test("syncCustomers: saved customers missing from the new map are deleted", async () => {
  const fresh = `fresh-${suffix}`;
  const stale = `stale-${suffix}`;
  await saveCustomer({
    buyerName: stale,
    orderCount: 3,
    firstOrderDate: "2026-01-01T00:00:00.000Z",
    lastOrderDate: "2026-01-01T00:00:00.000Z",
    totalsByCurrency: { AUD: 42 },
    updatedAt: "2026-01-01T00:00:00.000Z",
  });

  await syncCustomers(
    new Map([
      [
        fresh,
        {
          orderCount: 1,
          firstOrderDate: "2026-02-01T00:00:00.000Z",
          lastOrderDate: "2026-02-01T00:00:00.000Z",
          totalsByCurrency: { AUD: 7 },
        },
      ],
    ]),
  );

  expect(await getCustomer(stale)).toEqual(null);
  expect(await getCustomer(fresh)).toMatchObject({ buyerName: fresh, orderCount: 1, totalsByCurrency: { AUD: 7 } });
});
