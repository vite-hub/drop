ALTER TABLE `drops` ADD `placed_at` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `drops` SET `placed_at` = `updated_at`;
