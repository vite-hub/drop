CREATE TABLE `drop_seen` (
	`user_id` text NOT NULL,
	`drop_id` text NOT NULL,
	`at` integer NOT NULL,
	`version` integer NOT NULL,
	CONSTRAINT `drop_seen_pk` PRIMARY KEY(`user_id`, `drop_id`),
	CONSTRAINT `fk_drop_seen_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_seen_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `drop_seen_drop_idx` ON `drop_seen` (`drop_id`);
