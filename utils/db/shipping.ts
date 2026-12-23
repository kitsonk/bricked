import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { orderShippingOverrides, shipListAddresses, shippingMethodEnrichments } from "@/utils/db/schema.ts";
import { getSetting, setSetting } from "@/utils/db/settings.ts";
import type {
  AusPostAddress,
  BLShippingMethod,
  LocalShippingOverride,
  ShippingMethodEnrichment,
} from "@/utils/types.ts";

export interface ShippingMethodsCache {
  methods: BLShippingMethod[];
  fetchedAt: string;
}

export async function getShippingMethodsCache(): Promise<ShippingMethodsCache | null> {
  return await getSetting<ShippingMethodsCache>("shipping_methods_cache");
}

export async function saveShippingMethodsCache(cache: ShippingMethodsCache): Promise<void> {
  await setSetting("shipping_methods_cache", cache);
}

export async function getShippingMethodEnrichment(methodId: number): Promise<ShippingMethodEnrichment | null> {
  const row = db()
    .select()
    .from(shippingMethodEnrichments)
    .where(eq(shippingMethodEnrichments.methodId, methodId))
    .get();
  return row ? { hasTracking: row.hasTracking, printLabel: row.printLabel } : null;
}

export async function saveShippingMethodEnrichment(
  methodId: number,
  enrichment: ShippingMethodEnrichment,
): Promise<void> {
  db()
    .insert(shippingMethodEnrichments)
    .values({ methodId, ...enrichment })
    .onConflictDoUpdate({
      target: shippingMethodEnrichments.methodId,
      set: { hasTracking: enrichment.hasTracking, printLabel: enrichment.printLabel },
    })
    .run();
}

export async function deleteShippingMethodEnrichment(methodId: number): Promise<void> {
  db().delete(shippingMethodEnrichments).where(eq(shippingMethodEnrichments.methodId, methodId)).run();
}

export async function listShippingMethodEnrichments(): Promise<Map<number, ShippingMethodEnrichment>> {
  const rows = db().select().from(shippingMethodEnrichments).all();
  const map = new Map<number, ShippingMethodEnrichment>();
  for (const row of rows) {
    map.set(row.methodId, { hasTracking: row.hasTracking, printLabel: row.printLabel });
  }
  return map;
}

export async function getShippingOverride(orderId: number): Promise<LocalShippingOverride | null> {
  const row = db().select().from(orderShippingOverrides).where(eq(orderShippingOverrides.orderId, orderId)).get();
  return row ? { methodId: row.methodId, methodName: row.methodName, updatedAt: row.updatedAt } : null;
}

export async function saveShippingOverride(orderId: number, override: LocalShippingOverride): Promise<void> {
  db()
    .insert(orderShippingOverrides)
    .values({
      orderId,
      methodId: override.methodId,
      methodName: override.methodName,
      updatedAt: override.updatedAt,
    })
    .onConflictDoUpdate({
      target: orderShippingOverrides.orderId,
      set: {
        methodId: override.methodId,
        methodName: override.methodName,
        updatedAt: override.updatedAt,
      },
    })
    .run();
}

export async function getShipListAddress(orderId: number): Promise<AusPostAddress | null> {
  const row = db().select().from(shipListAddresses).where(eq(shipListAddresses.orderId, orderId)).get();
  if (!row) return null;
  return {
    recipientName: row.recipientName,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    addressLine3: row.addressLine3,
    suburb: row.suburb,
    state: row.state,
    postcode: row.postcode,
  };
}

export async function saveShipListAddress(orderId: number, address: AusPostAddress): Promise<void> {
  db()
    .insert(shipListAddresses)
    .values({ orderId, ...address })
    .onConflictDoUpdate({
      target: shipListAddresses.orderId,
      set: {
        recipientName: address.recipientName,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2,
        addressLine3: address.addressLine3,
        suburb: address.suburb,
        state: address.state,
        postcode: address.postcode,
      },
    })
    .run();
}
