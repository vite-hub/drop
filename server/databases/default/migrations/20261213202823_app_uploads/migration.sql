CREATE TABLE `app_uploads` (
	`id` text PRIMARY KEY,
	`user_id` text UNIQUE,
	`expires_at` integer NOT NULL,
	`busy_until` integer DEFAULT 0 NOT NULL,
	`files` text NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL,
	`upload_id` text,
	`parts` text NOT NULL
);
