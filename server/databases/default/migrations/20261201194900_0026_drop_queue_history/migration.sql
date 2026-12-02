CREATE TABLE `drop_queue_scans` (
	`drop_id` text PRIMARY KEY,
	`version` integer NOT NULL,
	CONSTRAINT `fk_drop_queue_scans_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `drop_queue_tasks` (
	`drop_id` text NOT NULL,
	`task_id` text NOT NULL,
	`title` text NOT NULL,
	`options` text NOT NULL,
	`first_version` integer NOT NULL,
	`last_version` integer NOT NULL,
	CONSTRAINT `drop_queue_tasks_pk` PRIMARY KEY(`drop_id`, `task_id`),
	CONSTRAINT `fk_drop_queue_tasks_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `drop_queue_tasks_last_idx` ON `drop_queue_tasks` (`drop_id`,`last_version`);
