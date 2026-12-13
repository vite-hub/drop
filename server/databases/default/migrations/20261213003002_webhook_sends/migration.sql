CREATE TABLE `webhook_sends` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`webhook_id` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `webhook_sends_webhook_idx` ON `webhook_sends` (`webhook_id`,`at`);--> statement-breakpoint
CREATE INDEX `webhook_sends_at_idx` ON `webhook_sends` (`at`);
