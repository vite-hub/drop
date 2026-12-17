DELETE FROM `inbox_messages` WHERE `kind` = 'share' AND `body` LIKE 'You can now comment on “%' AND `conversation_id` IN (SELECT `conversation_id` FROM `inbox_messages` WHERE `kind` = 'comment_request');--> statement-breakpoint
DELETE FROM `inbox_messages` WHERE `kind` IN ('invitation', 'comment_request');--> statement-breakpoint
DROP INDEX `inbox_messages_access_idx`;