-- 0098 took these out of the schema. Nothing reads or writes them, so their values go without a copy.
DROP TABLE `drop_agent_sessions`;--> statement-breakpoint
DROP TABLE `push_subscriptions`;--> statement-breakpoint
DROP TABLE `push_keys`;--> statement-breakpoint
ALTER TABLE `drops` DROP COLUMN `public_until`;--> statement-breakpoint
ALTER TABLE `drops` DROP COLUMN `agent_project`;--> statement-breakpoint
ALTER TABLE `inbox_messages` DROP COLUMN `access_role`;--> statement-breakpoint
ALTER TABLE `inbox_messages` DROP COLUMN `access_state`;
