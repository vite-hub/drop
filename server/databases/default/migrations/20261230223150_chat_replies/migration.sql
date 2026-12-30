CREATE TABLE `comment_reply_targets` (
	`message_id` text PRIMARY KEY,
	`reply_to` text NOT NULL,
	CONSTRAINT `fk_comment_reply_targets_message_id_vitehub_comment_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `vitehub_comment_messages`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `drop_pick_messages` ADD `reply_to` text;