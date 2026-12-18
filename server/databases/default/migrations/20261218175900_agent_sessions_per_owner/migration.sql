DROP TRIGGER `drop_agent_sessions_insert`;--> statement-breakpoint
DROP TRIGGER `drop_agent_sessions_publish`;--> statement-breakpoint
DROP TRIGGER `drop_agent_session_started`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_drop_agent_sessions` (
	`drop_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`session` text NOT NULL,
	`harness` text,
	`last_published_at` integer,
	`picked_by` text,
	`picked_at` integer,
	CONSTRAINT `drop_agent_sessions_pk` PRIMARY KEY(`drop_id`, `owner_id`, `session`),
	CONSTRAINT `fk_drop_agent_sessions_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_agent_sessions_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_drop_agent_sessions`(`drop_id`, `owner_id`, `session`, `harness`, `last_published_at`, `picked_by`, `picked_at`) SELECT `drop_id`, `owner_id`, `session`, `harness`, `last_published_at`, `picked_by`, `picked_at` FROM `drop_agent_sessions`;--> statement-breakpoint
DROP TABLE `drop_agent_sessions`;--> statement-breakpoint
ALTER TABLE `__new_drop_agent_sessions` RENAME TO `drop_agent_sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;;--> statement-breakpoint
CREATE TRIGGER drop_agent_sessions_insert AFTER INSERT ON drops
WHEN coalesce(NEW.publisher_id, NEW.session_publisher_id) = NEW.owner_id
  AND json_extract(NEW.agent, '$.session.thread') IS NOT NULL BEGIN
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, harness, last_published_at)
  VALUES (NEW.id, NEW.owner_id, json_extract(NEW.agent, '$.session.thread'), json_extract(NEW.agent, '$.harness'), NEW.updated_at)
  ON CONFLICT (drop_id, owner_id, session) DO UPDATE
    SET harness = excluded.harness, last_published_at = excluded.last_published_at;
END;
--> statement-breakpoint
CREATE TRIGGER drop_agent_sessions_publish AFTER UPDATE OF version ON drops
WHEN coalesce(NEW.publisher_id, NEW.session_publisher_id) = NEW.owner_id
  AND json_extract(NEW.agent, '$.session.thread') IS NOT NULL BEGIN
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, harness, last_published_at)
  VALUES (NEW.id, NEW.owner_id, json_extract(NEW.agent, '$.session.thread'), json_extract(NEW.agent, '$.harness'), NEW.updated_at)
  ON CONFLICT (drop_id, owner_id, session) DO UPDATE
    SET harness = excluded.harness, last_published_at = excluded.last_published_at;
END;
--> statement-breakpoint
CREATE TRIGGER drop_agent_session_started AFTER UPDATE OF status ON agent_feed_events
WHEN NEW.kind = 'start' AND NEW.status = 'delivered' AND OLD.status IN ('sent', 'queued', 'working') BEGIN
  UPDATE drop_agent_sessions SET picked_by = NULL, picked_at = NULL
    WHERE drop_id = NEW.drop_id AND owner_id = NEW.owner_id;
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, picked_by, picked_at)
    VALUES (NEW.drop_id, NEW.owner_id, NEW.session, 'owner', NEW.acked_at)
    ON CONFLICT (drop_id, owner_id, session) DO UPDATE SET picked_by = 'owner', picked_at = NEW.acked_at;
  DELETE FROM drop_agent_sessions WHERE drop_id = NEW.drop_id AND owner_id = NEW.owner_id
    AND picked_at IS NULL AND last_published_at IS NULL;
END;
