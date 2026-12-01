CREATE TABLE `drop_approvals` (
	`drop_id` text PRIMARY KEY,
	`user_id` text,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `fk_drop_approvals_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_approvals_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
