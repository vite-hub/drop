CREATE TABLE `agent_feed_listeners` (
	`owner_id` text NOT NULL,
	`listener` text NOT NULL,
	`starts` integer NOT NULL,
	`until` integer NOT NULL,
	CONSTRAINT `agent_feed_listeners_pk` PRIMARY KEY(`owner_id`, `listener`),
	CONSTRAINT `fk_agent_feed_listeners_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
