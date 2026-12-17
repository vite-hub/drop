CREATE TABLE `agent_feed_events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`id` text DEFAULT (lower(hex(randomblob(12)))) NOT NULL UNIQUE,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`drop_id` text NOT NULL,
	`version` integer NOT NULL,
	`message_id` text,
	`question_id` text,
	`action_id` text,
	`session` text,
	`project` text,
	`created_at` integer NOT NULL,
	`status` text DEFAULT 'sent' NOT NULL,
	`via` text,
	`returned_at` integer,
	`acked_at` integer,
	CONSTRAINT `fk_agent_feed_events_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_agent_feed_events_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `agent_machines` (
	`owner_id` text NOT NULL,
	`machine` text NOT NULL,
	`last_poll_at` integer NOT NULL,
	CONSTRAINT `agent_machines_pk` PRIMARY KEY(`owner_id`, `machine`),
	CONSTRAINT `fk_agent_machines_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `agent_feed_events_owner` ON `agent_feed_events` (`owner_id`,`status`,`seq`);--> statement-breakpoint
CREATE INDEX `agent_feed_events_drop` ON `agent_feed_events` (`drop_id`);