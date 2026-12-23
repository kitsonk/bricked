import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { BLOrderSummary, OrderStatus, RuleCondition } from "@/utils/types.ts";

export const settings = sqliteTable("bricked_settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>().notNull(),
});

export const cache = sqliteTable(
  "bricked_cache",
  {
    namespace: text("namespace").notNull(),
    key: text("key").notNull(),
    value: text("value", { mode: "json" }).$type<unknown>().notNull(),
    savedAt: text("saved_at"),
    expiresAt: integer("expires_at"),
  },
  (t) => [primaryKey({ columns: [t.namespace, t.key] })],
);

export const notifications = sqliteTable("bricked_notifications", {
  id: text("id").primaryKey(),
  resourceId: integer("resource_id").notNull(),
  resourceType: text("resource_type").notNull(),
  notificationType: text("notification_type").notNull(),
  receivedAt: text("received_at").notNull(),
});

export const customers = sqliteTable("bricked_customers", {
  buyerName: text("buyer_name").primaryKey(),
  orderCount: integer("order_count").notNull(),
  firstOrderDate: text("first_order_date").notNull(),
  lastOrderDate: text("last_order_date").notNull(),
  totalsByCurrency: text("totals_by_currency", { mode: "json" }).$type<Record<string, number>>().notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const orderCache = sqliteTable("bricked_order_cache", {
  orderId: integer("order_id").primaryKey(),
  dateOrdered: text("date_ordered").notNull(),
  sellerName: text("seller_name").notNull(),
  storeName: text("store_name").notNull(),
  buyerName: text("buyer_name").notNull(),
  totalCount: integer("total_count").notNull(),
  uniqueCount: integer("unique_count").notNull(),
  status: text("status").$type<OrderStatus>().notNull(),
  payment: text("payment", { mode: "json" }).$type<BLOrderSummary["payment"]>().notNull(),
  cost: text("cost", { mode: "json" }).$type<BLOrderSummary["cost"]>().notNull(),
});

export const colors = sqliteTable("bricked_colors", {
  colorId: integer("color_id").primaryKey(),
  colorName: text("color_name").notNull(),
  colorCode: text("color_code").notNull(),
  colorType: text("color_type").notNull(),
});

export const driveThruTemplates = sqliteTable("bricked_drive_thru_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const driveThruRules = sqliteTable("bricked_drive_thru_rules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  templateId: text("template_id").notNull(),
  conditions: text("conditions", { mode: "json" }).$type<RuleCondition[]>().notNull(),
  priority: integer("priority").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const driveThruSent = sqliteTable("bricked_drive_thru_sent", {
  orderId: integer("order_id").primaryKey(),
  templateId: text("template_id"),
  templateName: text("template_name"),
  sentAt: text("sent_at").notNull(),
});

export const packageTypes = sqliteTable("bricked_package_types", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  lengthCm: real("length_cm").notNull(),
  widthCm: real("width_cm").notNull(),
  heightCm: real("height_cm").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const shippingMethodEnrichments = sqliteTable("bricked_shipping_method_enrichments", {
  methodId: integer("method_id").primaryKey(),
  hasTracking: integer("has_tracking", { mode: "boolean" }).notNull(),
  printLabel: integer("print_label", { mode: "boolean" }).notNull(),
});

export const orderShippingOverrides = sqliteTable("bricked_order_shipping_overrides", {
  orderId: integer("order_id").primaryKey(),
  methodId: integer("method_id").notNull(),
  methodName: text("method_name").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const shipListAddresses = sqliteTable("bricked_ship_list_addresses", {
  orderId: integer("order_id").primaryKey(),
  recipientName: text("recipient_name").notNull(),
  addressLine1: text("address_line1").notNull(),
  addressLine2: text("address_line2").notNull(),
  addressLine3: text("address_line3").notNull(),
  suburb: text("suburb").notNull(),
  state: text("state").notNull(),
  postcode: text("postcode").notNull(),
});

export const bans = sqliteTable("bricked_bans", {
  ip: text("ip").primaryKey(),
  expiresAt: integer("expires_at").notNull(),
});

export const banCounters = sqliteTable("bricked_ban_counters", {
  ip: text("ip").primaryKey(),
  count: integer("count").notNull(),
  windowStart: integer("window_start").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const logRecords = sqliteTable(
  "bricked_log_records",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    timestamp: integer("timestamp").notNull(),
    level: text("level").notNull(),
    category: text("category", { mode: "json" }).$type<string[]>().notNull(),
    message: text("message").notNull(),
  },
  (t) => [index("bricked_log_records_order_idx").on(t.timestamp, t.sequence)],
);
