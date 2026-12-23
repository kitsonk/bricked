CREATE TABLE `bricked_ban_counters` (
	`ip` text PRIMARY KEY,
	`count` integer NOT NULL,
	`window_start` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_bans` (
	`ip` text PRIMARY KEY,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_cache` (
	`namespace` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`saved_at` text,
	`expires_at` integer,
	CONSTRAINT `bricked_cache_pk` PRIMARY KEY(`namespace`, `key`)
);
--> statement-breakpoint
CREATE TABLE `bricked_colors` (
	`color_id` integer PRIMARY KEY,
	`color_name` text NOT NULL,
	`color_code` text NOT NULL,
	`color_type` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_customers` (
	`buyer_name` text PRIMARY KEY,
	`order_count` integer NOT NULL,
	`first_order_date` text NOT NULL,
	`last_order_date` text NOT NULL,
	`totals_by_currency` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_drive_thru_rules` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`template_id` text NOT NULL,
	`conditions` text NOT NULL,
	`priority` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_drive_thru_sent` (
	`order_id` integer PRIMARY KEY,
	`template_id` text,
	`template_name` text,
	`sent_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_drive_thru_templates` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_log_records` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`timestamp` integer NOT NULL,
	`level` text NOT NULL,
	`category` text NOT NULL,
	`message` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_notifications` (
	`id` text PRIMARY KEY,
	`resource_id` integer NOT NULL,
	`resource_type` text NOT NULL,
	`notification_type` text NOT NULL,
	`received_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_order_cache` (
	`order_id` integer PRIMARY KEY,
	`date_ordered` text NOT NULL,
	`seller_name` text NOT NULL,
	`store_name` text NOT NULL,
	`buyer_name` text NOT NULL,
	`total_count` integer NOT NULL,
	`unique_count` integer NOT NULL,
	`status` text NOT NULL,
	`payment` text NOT NULL,
	`cost` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_order_shipping_overrides` (
	`order_id` integer PRIMARY KEY,
	`method_id` integer NOT NULL,
	`method_name` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_package_types` (
	`id` text PRIMARY KEY,
	`label` text NOT NULL,
	`length_cm` real NOT NULL,
	`width_cm` real NOT NULL,
	`height_cm` real NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_settings` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_ship_list_addresses` (
	`order_id` integer PRIMARY KEY,
	`recipient_name` text NOT NULL,
	`address_line1` text NOT NULL,
	`address_line2` text NOT NULL,
	`address_line3` text NOT NULL,
	`suburb` text NOT NULL,
	`state` text NOT NULL,
	`postcode` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bricked_shipping_method_enrichments` (
	`method_id` integer PRIMARY KEY,
	`has_tracking` integer NOT NULL,
	`print_label` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bricked_log_records_order_idx` ON `bricked_log_records` (`timestamp`,`sequence`);