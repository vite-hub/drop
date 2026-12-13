CREATE TABLE `webhook_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`owner_key` text NOT NULL,
	`actor_id` text NOT NULL,
	`host` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `webhook_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`webhook_id` text NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`actor_id` text,
	`action` text NOT NULL,
	`detail` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `webhook_policies` (
	`team_id` text PRIMARY KEY,
	`policy` text NOT NULL,
	`delegates` text NOT NULL,
	`hosts` text NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_webhook_policies_team_id_organization_id_fk` FOREIGN KEY (`team_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`manager_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`host` text NOT NULL,
	`url` text NOT NULL,
	`secret` text NOT NULL,
	`next_secret` text,
	`secret_shown` integer DEFAULT false NOT NULL,
	`events` text NOT NULL,
	`scope_kind` text NOT NULL,
	`scope_id` text,
	`state` text NOT NULL,
	`paused_reason` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`verified_revision` integer,
	`code_hash` text,
	`code_revision` integer,
	`code_expires_at` integer,
	`code_attempts` integer DEFAULT 0 NOT NULL,
	`cursor` integer,
	`endpoint_id` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`activated_at` integer
);
--> statement-breakpoint
CREATE INDEX `webhook_attempts_owner_idx` ON `webhook_attempts` (`owner_key`,`at`);--> statement-breakpoint
CREATE INDEX `webhook_attempts_actor_idx` ON `webhook_attempts` (`actor_id`,`host`,`at`);--> statement-breakpoint
CREATE INDEX `webhook_audit_webhook_idx` ON `webhook_audit` (`webhook_id`,`at`);--> statement-breakpoint
CREATE INDEX `webhook_audit_owner_idx` ON `webhook_audit` (`owner_kind`,`owner_id`,`at`);--> statement-breakpoint
CREATE INDEX `webhooks_owner_idx` ON `webhooks` (`owner_kind`,`owner_id`);--> statement-breakpoint
CREATE INDEX `webhooks_state_idx` ON `webhooks` (`state`);
