CREATE TABLE `agent_listeners` (
	`key` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	CONSTRAINT `fk_agent_listeners_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
