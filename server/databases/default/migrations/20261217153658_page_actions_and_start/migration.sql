ALTER TABLE `drop_versions` ADD `page_actions` text;--> statement-breakpoint
ALTER TABLE `drops` ADD `page_actions` text;--> statement-breakpoint
ALTER TABLE `drops` ADD `agent_project` text;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_feed_events_pending_start` ON `agent_feed_events` (`drop_id`) WHERE "agent_feed_events"."kind" = 'start' and "agent_feed_events"."status" = 'sent';