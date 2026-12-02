CREATE TABLE `drop_seen` (
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	CONSTRAINT `drop_seen_pk` PRIMARY KEY(`user_id`, `message_id`),
	CONSTRAINT `fk_drop_seen_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_seen_message_id_vitehub_comment_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `vitehub_comment_messages`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `drop_seen_message_idx` ON `drop_seen` (`message_id`);
