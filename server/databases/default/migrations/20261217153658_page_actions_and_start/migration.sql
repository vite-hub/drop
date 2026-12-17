ALTER TABLE `drop_versions` ADD `page_actions` text;--> statement-breakpoint
ALTER TABLE `drops` ADD `page_actions` text;--> statement-breakpoint
ALTER TABLE `drops` ADD `agent_project` text;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_feed_events_pending_start` ON `agent_feed_events` (`drop_id`) WHERE "agent_feed_events"."kind" = 'start' and "agent_feed_events"."status" in ('sent', 'queued', 'working');--> statement-breakpoint
CREATE TRIGGER drop_agent_session_started AFTER UPDATE OF status ON agent_feed_events
WHEN NEW.kind = 'start' AND NEW.status = 'delivered' AND OLD.status IN ('sent', 'queued', 'working') BEGIN
  UPDATE drop_agent_sessions SET picked_by = NULL, picked_at = NULL
    WHERE drop_id = NEW.drop_id AND owner_id = NEW.owner_id;
  INSERT INTO drop_agent_sessions (drop_id, owner_id, session, picked_by, picked_at)
    VALUES (NEW.drop_id, NEW.owner_id, NEW.session, 'owner', NEW.acked_at)
    ON CONFLICT (drop_id, session) DO UPDATE SET picked_by = 'owner', picked_at = NEW.acked_at;
  DELETE FROM drop_agent_sessions WHERE drop_id = NEW.drop_id AND owner_id = NEW.owner_id
    AND picked_at IS NULL AND last_published_at IS NULL;
END;
