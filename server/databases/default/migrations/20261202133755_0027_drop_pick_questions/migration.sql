CREATE TABLE `__new_drop_picks` (
	`drop_id` text NOT NULL,
	`question_index` integer DEFAULT 0 NOT NULL,
	`user_id` text,
	`choices` text NOT NULL,
	`text` text,
	`question` text NOT NULL,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `drop_picks_pk` PRIMARY KEY(`drop_id`, `question_index`),
	CONSTRAINT `fk_drop_picks_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_picks_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_drop_picks`(`drop_id`, `user_id`, `choices`, `text`, `question`, `version`, `at`) SELECT `drop_id`, `user_id`, `choices`, `text`, `question`, `version`, `at` FROM `drop_picks`;--> statement-breakpoint
DROP TABLE `drop_picks`;--> statement-breakpoint
ALTER TABLE `__new_drop_picks` RENAME TO `drop_picks`;
--> statement-breakpoint
CREATE TABLE `upload_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`decision` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `upload_decisions_expiry` ON `upload_decisions` (`expires_at`);
