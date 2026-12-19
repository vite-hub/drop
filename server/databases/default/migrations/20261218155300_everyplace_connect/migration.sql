ALTER TABLE `agent_feed_events` ADD `taken_by` text;--> statement-breakpoint
ALTER TABLE `agent_feed_events` ADD `declined` text DEFAULT ('[]') NOT NULL;