PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_drop_picks` (
	`drop_id` text NOT NULL,
	`question_id` text NOT NULL,
	`voter` text DEFAULT '' NOT NULL,
	`user_id` text,
	`choices` text NOT NULL,
	`text` text,
	`images` text,
	`question` text NOT NULL,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `drop_picks_pk` PRIMARY KEY(`drop_id`, `question_id`, `voter`),
	CONSTRAINT `fk_drop_picks_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_picks_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
-- Each person now answers a question for themselves, so every answer so far becomes the vote of whoever gave it.
INSERT INTO `__new_drop_picks`(`drop_id`, `question_id`, `voter`, `user_id`, `choices`, `text`, `images`, `question`, `version`, `at`) SELECT `drop_id`, `question_id`, coalesce(`user_id`, ':legacy'), `user_id`, `choices`, `text`, `images`, `question`, `version`, `at` FROM `drop_picks`;--> statement-breakpoint
DROP TABLE `drop_picks`;--> statement-breakpoint
ALTER TABLE `__new_drop_picks` RENAME TO `drop_picks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `drop_pick_messages` ADD `shared` integer DEFAULT false NOT NULL;
