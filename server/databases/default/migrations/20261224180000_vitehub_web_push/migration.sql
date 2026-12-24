CREATE TABLE `vitehub_web_push_keys` (
	`id` text PRIMARY KEY,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `vitehub_web_push_subscriptions` (
	`endpoint` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`session_id` text,
	`device` text,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `vitehub_web_push_subscriptions_user` ON `vitehub_web_push_subscriptions` (`user_id`);
--> statement-breakpoint
INSERT INTO `vitehub_web_push_keys` (`id`, `public_key`, `private_key`) SELECT 'vapid', `public_key`, `private_key` FROM `push_keys` WHERE `id` = 1;
--> statement-breakpoint
INSERT INTO `vitehub_web_push_subscriptions` (`endpoint`, `user_id`, `session_id`, `p256dh`, `auth`, `created_at`) SELECT `endpoint`, `user_id`, `session_id`, `p256dh`, `auth`, `created_at` FROM `push_subscriptions`;
