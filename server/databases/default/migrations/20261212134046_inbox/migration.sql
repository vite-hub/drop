CREATE TABLE `inbox_deliveries` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`drop_id` text NOT NULL,
	`kind` text NOT NULL,
	`folder_id` text,
	`at` integer NOT NULL,
	`read_at` integer,
	CONSTRAINT `inbox_deliveries_pk` PRIMARY KEY(`user_id`, `message_id`),
	CONSTRAINT `fk_inbox_deliveries_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_deliveries_message_id_vitehub_comment_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `vitehub_comment_messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_deliveries_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_deliveries_folder_id_drops_id_fk` FOREIGN KEY (`folder_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `inbox_follows` (
	`user_id` text NOT NULL,
	`folder_id` text NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `inbox_follows_pk` PRIMARY KEY(`user_id`, `folder_id`),
	CONSTRAINT `fk_inbox_follows_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_follows_folder_id_drops_id_fk` FOREIGN KEY (`folder_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `inbox_messages` (
	`id` text PRIMARY KEY,
	`conversation_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`drop_id` text,
	`link` text,
	`agent` text,
	`created_at` integer NOT NULL,
	`read_at` integer,
	CONSTRAINT `fk_inbox_messages_sender_id_user_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_messages_recipient_id_user_id_fk` FOREIGN KEY (`recipient_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_inbox_messages_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `inbox_deliveries_user_at_idx` ON `inbox_deliveries` (`user_id`,`at`);--> statement-breakpoint
CREATE INDEX `inbox_deliveries_user_drop_idx` ON `inbox_deliveries` (`user_id`,`drop_id`,`at`);--> statement-breakpoint
CREATE INDEX `inbox_deliveries_message_idx` ON `inbox_deliveries` (`message_id`);--> statement-breakpoint
CREATE INDEX `inbox_deliveries_drop_idx` ON `inbox_deliveries` (`drop_id`);--> statement-breakpoint
CREATE INDEX `inbox_deliveries_folder_idx` ON `inbox_deliveries` (`folder_id`);--> statement-breakpoint
CREATE INDEX `inbox_follows_folder_idx` ON `inbox_follows` (`folder_id`);--> statement-breakpoint
CREATE INDEX `inbox_messages_recipient_idx` ON `inbox_messages` (`recipient_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inbox_messages_conversation_idx` ON `inbox_messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inbox_messages_sender_idx` ON `inbox_messages` (`sender_id`);--> statement-breakpoint
CREATE INDEX `inbox_messages_drop_idx` ON `inbox_messages` (`drop_id`);