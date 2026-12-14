ALTER TABLE `inbox_messages` ADD `access_role` text;--> statement-breakpoint
ALTER TABLE `inbox_messages` ADD `access_state` text;--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_messages_access_idx` ON `inbox_messages` (`drop_id`,`sender_id`,`recipient_id`) WHERE "inbox_messages"."access_state" IN ('pending', 'accepted');