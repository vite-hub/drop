CREATE TABLE `agent_deliveries` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
	`recipient` text NOT NULL,
	`agent_id` text NOT NULL,
	`message_id` text NOT NULL,
	`version` integer NOT NULL,
	`comment` integer,
	`question` text,
	`shared` integer,
	`at` integer NOT NULL,
	`receipt` text,
	`claimed_at` integer,
	`acknowledged_at` integer,
	CONSTRAINT `fk_agent_deliveries_recipient_agent_targets_id_fk` FOREIGN KEY (`recipient`) REFERENCES `agent_targets`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_agent_deliveries_agent_id_agent_targets_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `agent_targets`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `agent_publications` (
	`drop_id` text NOT NULL,
	`version` integer NOT NULL,
	`agent_id` text NOT NULL,
	CONSTRAINT `agent_publications_pk` PRIMARY KEY(`drop_id`, `version`),
	CONSTRAINT `fk_agent_publications_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_agent_publications_agent_id_agent_targets_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `agent_targets`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `agent_targets` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`drop_id` text NOT NULL,
	`key_hash` text NOT NULL,
	`name` text NOT NULL,
	CONSTRAINT `fk_agent_targets_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_agent_targets_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_deliveries_message` ON `agent_deliveries` (`recipient`,`message_id`);--> statement-breakpoint
CREATE INDEX `agent_deliveries_agent` ON `agent_deliveries` (`agent_id`,`acknowledged_at`);--> statement-breakpoint
CREATE INDEX `agent_publications_agent` ON `agent_publications` (`agent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_targets_session` ON `agent_targets` (`user_id`,`key_hash`,`drop_id`);--> statement-breakpoint
CREATE INDEX `agent_targets_drop` ON `agent_targets` (`drop_id`,`user_id`);