CREATE TABLE `drop_pick_resolutions` (
	`drop_id` text NOT NULL,
	`question_id` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`user_id` text,
	`agent` text,
	`at` integer NOT NULL,
	CONSTRAINT `drop_pick_resolutions_pk` PRIMARY KEY(`drop_id`, `question_id`, `shared`),
	CONSTRAINT `fk_drop_pick_resolutions_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_pick_resolutions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
