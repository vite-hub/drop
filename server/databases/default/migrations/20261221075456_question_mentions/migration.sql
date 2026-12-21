CREATE TABLE `inbox_pick_mentions` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`read_at` integer,
	`done` integer,
	`done_by` text,
	`snoozed_until` integer,
	CONSTRAINT `inbox_pick_mentions_pk` PRIMARY KEY(`user_id`, `message_id`),
	CONSTRAINT `fk_inbox_pick_mentions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_pick_mentions_message_id_drop_pick_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `drop_pick_messages`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `drop_pick_messages` ADD `mentions` text;--> statement-breakpoint
CREATE INDEX `inbox_pick_mentions_message_idx` ON `inbox_pick_mentions` (`message_id`);--> statement-breakpoint
CREATE INDEX `inbox_pick_mentions_wake_idx` ON `inbox_pick_mentions` (`user_id`,`snoozed_until`) WHERE "inbox_pick_mentions"."snoozed_until" IS NOT NULL;