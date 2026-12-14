ALTER TABLE `inbox_deliveries` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `inbox_messages` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `inbox_task_receipts` ADD `is_read` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `inbox_task_receipts` ADD `snoozed_until` integer;
