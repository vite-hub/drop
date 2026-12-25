CREATE INDEX `drops_root_team_idx` ON `drops` (`team_id`) WHERE "drops"."team_folder" = 1 AND "drops"."parent_id" IS NULL;
