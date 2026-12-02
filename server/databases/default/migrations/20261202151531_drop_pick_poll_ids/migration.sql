PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_drop_picks` (
	`drop_id` text NOT NULL,
	`question_id` text NOT NULL,
	`user_id` text,
	`choices` text NOT NULL,
	`text` text,
	`question` text NOT NULL,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `drop_picks_pk` PRIMARY KEY(`drop_id`, `question_id`),
	CONSTRAINT `fk_drop_picks_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_picks_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_drop_picks`(`drop_id`, `question_id`, `user_id`, `choices`, `text`, `question`, `version`, `at`) SELECT `drop_id`, `question_id`, `user_id`, `choices`, `text`, `question`, `version`, `at` FROM `drop_picks`;--> statement-breakpoint
DROP TABLE `drop_picks`;--> statement-breakpoint
ALTER TABLE `__new_drop_picks` RENAME TO `drop_picks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
--> statement-breakpoint
-- Questions stored before polls had no id. Each takes its index, the id its migrated picks now carry.
UPDATE `drops` SET `decisions` = (SELECT json_group_array(CASE WHEN json_type(`value`, '$.id') = 'text' THEN json(`value`) ELSE json_set(`value`, '$.id', CAST(`key` AS TEXT)) END) FROM (SELECT `key`, `value` FROM json_each(`drops`.`decisions`) ORDER BY `key`)) WHERE json_valid(`decisions`) AND json_type(`decisions`) = 'array';
