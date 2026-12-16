CREATE TABLE `comment_field_schemas` (
	`team_id` text PRIMARY KEY,
	`schema` text NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_comment_field_schemas_team_id_organization_id_fk` FOREIGN KEY (`team_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE
);
