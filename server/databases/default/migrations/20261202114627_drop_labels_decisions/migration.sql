CREATE TABLE `drop_labels` (
	`owner_id` text NOT NULL,
	`key` text NOT NULL,
	`project_ref` text,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text,
	`description` text,
	`next` integer DEFAULT 1 NOT NULL,
	`locked` integer DEFAULT false NOT NULL,
	CONSTRAINT `drop_labels_pk` PRIMARY KEY(`owner_id`, `key`)
);
--> statement-breakpoint
CREATE TABLE `drop_picks` (
	`drop_id` text PRIMARY KEY,
	`user_id` text,
	`option` integer NOT NULL,
	`question` text NOT NULL,
	`title` text NOT NULL,
	`version` integer NOT NULL,
	`at` integer NOT NULL,
	CONSTRAINT `fk_drop_picks_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_picks_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE `drops` ADD `label_key` text;--> statement-breakpoint
ALTER TABLE `drops` ADD `label_number` integer;--> statement-breakpoint
ALTER TABLE `drops` ADD `decision` text;--> statement-breakpoint
CREATE UNIQUE INDEX `drop_labels_project_idx` ON `drop_labels` (`owner_id`,`project_ref`);--> statement-breakpoint
CREATE UNIQUE INDEX `drops_label_idx` ON `drops` (`owner_id`,`label_key`,`label_number`) WHERE "drops"."label_key" is not null;
