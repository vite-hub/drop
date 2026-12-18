ALTER TABLE `agent_feed_events` ADD `taken_by` text;--> statement-breakpoint
ALTER TABLE `agent_feed_events` ADD `declined` text DEFAULT ('[]') NOT NULL;--> statement-breakpoint
DROP INDEX `agent_machines_machine_id`;--> statement-breakpoint
DROP TABLE `agent_machines`;