CREATE TABLE `drop_agent_sessions` (
	`drop_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`session` text NOT NULL,
	`harness` text,
	`last_published_at` integer,
	`picked_by` text,
	`picked_at` integer,
	CONSTRAINT `drop_agent_sessions_pk` PRIMARY KEY(`drop_id`, `session`),
	CONSTRAINT `fk_drop_agent_sessions_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_drop_agent_sessions_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_feed_events_message` ON `agent_feed_events` (`message_id`);--> statement-breakpoint
INSERT INTO `drop_agent_sessions` (`drop_id`, `owner_id`, `session`, `harness`, `last_published_at`)
SELECT drop_id, owner_id, session, harness, max(published_at) FROM (
  SELECT d.id AS drop_id, d.owner_id AS owner_id, json_extract(v.agent, '$.session.thread') AS session,
    json_extract(v.agent, '$.harness') AS harness, v.created_at AS published_at
  FROM drop_versions v JOIN drops d ON d.id = v.drop_id WHERE v.publisher_id = d.owner_id
  UNION ALL
  SELECT id, owner_id, json_extract(agent, '$.session.thread'), json_extract(agent, '$.harness'), updated_at
  FROM drops WHERE coalesce(publisher_id, session_publisher_id) = owner_id
) WHERE session IS NOT NULL GROUP BY drop_id, session;
--> statement-breakpoint
CREATE TRIGGER drop_agent_sessions_insert AFTER INSERT ON drops
WHEN coalesce(NEW.publisher_id, NEW.session_publisher_id) = NEW.owner_id
  AND json_extract(NEW.agent, '$.session.thread') IS NOT NULL BEGIN
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, harness, last_published_at)
  VALUES (NEW.id, NEW.owner_id, json_extract(NEW.agent, '$.session.thread'), json_extract(NEW.agent, '$.harness'), NEW.updated_at)
  ON CONFLICT (drop_id, session) DO UPDATE
    SET owner_id = excluded.owner_id, harness = excluded.harness, last_published_at = excluded.last_published_at;
END;
--> statement-breakpoint
CREATE TRIGGER drop_agent_sessions_publish AFTER UPDATE OF version ON drops
WHEN coalesce(NEW.publisher_id, NEW.session_publisher_id) = NEW.owner_id
  AND json_extract(NEW.agent, '$.session.thread') IS NOT NULL BEGIN
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, harness, last_published_at)
  VALUES (NEW.id, NEW.owner_id, json_extract(NEW.agent, '$.session.thread'), json_extract(NEW.agent, '$.harness'), NEW.updated_at)
  ON CONFLICT (drop_id, session) DO UPDATE
    SET owner_id = excluded.owner_id, harness = excluded.harness, last_published_at = excluded.last_published_at;
END;
