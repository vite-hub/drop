UPDATE `drops`
SET `share` = CASE WHEN `team_folder` = 1 THEN 'team' ELSE 'private' END, `share_review` = NULL
WHERE `share` IN ('public', 'public_comment', 'public_edit')
  AND `public_until` <= cast(unixepoch('subsecond') * 1000 as integer);--> statement-breakpoint
UPDATE `drops` SET `public_until` = NULL WHERE `public_until` IS NOT NULL;
