CREATE TABLE `drop_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`drop_id` text NOT NULL,
	`user_id` text NOT NULL,
	`version` integer NOT NULL,
	`kind` text NOT NULL,
	`agent` text,
	`at` integer NOT NULL,
	CONSTRAINT `fk_drop_actions_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_actions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `drop_actions_drop_idx` ON `drop_actions` (`drop_id`,`id`);