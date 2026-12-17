ALTER TABLE `agent_machines` ADD `enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_machines` ADD `allow_start` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_machines` ADD `starts` integer;--> statement-breakpoint
ALTER TABLE `agent_machines` ADD `client_id` text;--> statement-breakpoint
-- A row without its client can't be disconnected. The computer's next poll writes it again.
DELETE FROM `agent_machines`;
