CREATE TABLE `drop_pick_messages` (
	`id` text PRIMARY KEY,
	`drop_id` text NOT NULL,
	`question_id` text NOT NULL,
	`user_id` text,
	`agent` text,
	`body` text NOT NULL,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	`edited_at` integer,
	CONSTRAINT `fk_drop_pick_messages_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_pick_messages_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `drop_pick_messages_question_idx` ON `drop_pick_messages` (`drop_id`,`question_id`,`at`);
--> statement-breakpoint
INSERT INTO `drop_pick_messages` (`id`, `drop_id`, `question_id`, `user_id`, `agent`, `body`, `version`, `at`, `edited_at`)
SELECT lower(hex(randomblob(16))), `drop_id`, `question_id`, `user_id`, NULL, `text`, `version`, `at`, NULL
FROM `drop_picks` WHERE trim(coalesce(`text`, '')) != '';
