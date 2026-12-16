CREATE TABLE `drop_decision_keys` (
	`owner_id` text NOT NULL,
	`key` text NOT NULL,
	`drop_id` text NOT NULL,
	CONSTRAINT `drop_decision_keys_pk` PRIMARY KEY(`owner_id`, `key`),
	CONSTRAINT `fk_drop_decision_keys_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_decision_keys_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `drop_decision_keys_drop_idx` ON `drop_decision_keys` (`drop_id`);