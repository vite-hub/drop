CREATE TABLE `inbox_task_receipts` (
	`user_id` text NOT NULL,
	`drop_id` text NOT NULL,
	`version` integer NOT NULL,
	`done_by` text,
	CONSTRAINT `inbox_task_receipts_pk` PRIMARY KEY(`user_id`, `drop_id`),
	CONSTRAINT `fk_inbox_task_receipts_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_task_receipts_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `inbox_deliveries` ADD `done_by` text;--> statement-breakpoint
ALTER TABLE `inbox_follows` ADD `queue` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `inbox_messages` ADD `done_by` text;
