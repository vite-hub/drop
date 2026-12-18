ALTER TABLE `agent_machines` ADD `machine_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_machines_machine_id` ON `agent_machines` (`owner_id`,`machine_id`);