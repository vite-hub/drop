CREATE TABLE `agent_listening` (
	`key_hash` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`until` integer NOT NULL,
	CONSTRAINT `fk_agent_listening_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
