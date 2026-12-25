DROP INDEX `drops_trash_idx`;--> statement-breakpoint
CREATE INDEX `drops_roots_idx` ON `drops` (`owner_id`,`updated_at`) WHERE "drops"."parent_id" is null;--> statement-breakpoint
CREATE INDEX `drops_trash_idx` ON `drops` (`trashed_at`) WHERE "drops"."trashed_at" is not null;