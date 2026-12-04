CREATE TABLE `comment_reply_sessions` (
	`message_id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	CONSTRAINT `fk_comment_reply_sessions_message_id_vitehub_comment_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `vitehub_comment_messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_comment_reply_sessions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `comment_resolution_sessions` (
	`thread_id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`resolved_at` integer NOT NULL,
	`url` text NOT NULL,
	CONSTRAINT `fk_comment_resolution_sessions_thread_id_vitehub_comment_threads_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `vitehub_comment_threads`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_comment_resolution_sessions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
