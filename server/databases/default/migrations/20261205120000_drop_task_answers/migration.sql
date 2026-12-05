-- ::queue is gone, and so are the decisions its tasks recorded. server/utils/answers.ts creates drop_answers on first use, so it may not exist yet.
CREATE TABLE IF NOT EXISTS `drop_answers` (`link` text NOT NULL, `question` text NOT NULL, `user_id` text NOT NULL, `kind` text NOT NULL, `first_choice` text NOT NULL, `first_correct` integer, `choice` text NOT NULL, `correct` integer, `attempts` integer NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL, PRIMARY KEY(`link`, `question`, `user_id`));
--> statement-breakpoint
DELETE FROM `drop_answers` WHERE `kind` = 'task';
