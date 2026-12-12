ALTER TABLE `watch_events` ADD `type` text;--> statement-breakpoint
ALTER TABLE `watch_events` ADD `occurred_at` integer;--> statement-breakpoint
ALTER TABLE `watch_events` ADD `activity_drop_id` text;--> statement-breakpoint
ALTER TABLE `watch_events` ADD `owner_id` text;--> statement-breakpoint
ALTER TABLE `watch_events` ADD `team_id` text;--> statement-breakpoint
ALTER TABLE `watch_events` ADD `folder_ids` text;
--> statement-breakpoint
CREATE TRIGGER watch_events_activity AFTER UPDATE OF activity_drop_id ON watch_events
WHEN NEW.type IS NOT NULL AND NEW.activity_drop_id IS NOT NULL BEGIN
  UPDATE watch_events SET (type, owner_id, team_id, folder_ids) = (
    WITH RECURSIVE up(id, parent_id, kind, role, team_folder, team_id, owner_id, n, visited) AS (
      SELECT id, parent_id, kind, role, team_folder, team_id, owner_id, 0, json_array(id) FROM drops WHERE id = NEW.activity_drop_id
      UNION ALL
      SELECT d.id, d.parent_id, d.kind, d.role, d.team_folder, d.team_id, d.owner_id, up.n + 1, json_insert(up.visited, '$[#]', d.id)
      FROM drops d JOIN up ON d.id = up.parent_id
      WHERE up.n < 10
        AND (d.team_folder = 1 OR (up.team_folder = 0 AND d.owner_id = up.owner_id))
        AND NOT EXISTS (SELECT 1 FROM json_each(up.visited) WHERE value = d.id)
    )
    SELECT
      CASE WHEN count(*) > 0 AND sum(coalesce(role IN ('notes', 'notes-folder'), 0)) = 0 THEN NEW.type END,
      max(CASE WHEN n = 0 THEN owner_id END),
      (SELECT team_id FROM up WHERE team_folder = 1 AND team_id IS NOT NULL ORDER BY n LIMIT 1),
      (SELECT json_group_array(id) FROM (SELECT id FROM up WHERE n > 0 AND kind = 'folder' ORDER BY n))
    FROM up
  )
  WHERE seq = NEW.seq;
END;
--> statement-breakpoint
DROP TRIGGER watch_vitehub_comment_messages_insert;
--> statement-breakpoint
CREATE TRIGGER watch_vitehub_comment_messages_insert AFTER INSERT ON vitehub_comment_messages
WHEN NEW.actor IS NULL BEGIN
  INSERT INTO watch_events (kind, message_id, occurred_at) VALUES ('comment', NEW.id, NEW.created_at);
  UPDATE watch_events SET type = 'comment.created', activity_drop_id = (
    SELECT coalesce((
      SELECT d.id FROM drops d
      WHERE json_valid(t.metadata) AND d.id = json_extract(t.metadata, '$.dropId')
        AND (d.id = t.subject_id OR d.parent_id = t.subject_id)
    ), t.subject_id)
    FROM vitehub_comment_threads t WHERE t.id = NEW.thread_id
  )
  WHERE seq = last_insert_rowid()
    AND EXISTS (SELECT 1 FROM vitehub_comment_threads WHERE id = NEW.thread_id AND subject_kind IN ('drop', 'site'));
END;
--> statement-breakpoint
CREATE TRIGGER watch_vitehub_comment_threads_insert AFTER INSERT ON vitehub_comment_threads
WHEN NEW.subject_kind IN ('drop', 'site') BEGIN
  UPDATE watch_events SET type = 'comment.created', activity_drop_id = coalesce((
    SELECT d.id FROM drops d
    WHERE json_valid(NEW.metadata) AND d.id = json_extract(NEW.metadata, '$.dropId')
      AND (d.id = NEW.subject_id OR d.parent_id = NEW.subject_id)
  ), NEW.subject_id)
  WHERE kind = 'comment' AND activity_drop_id IS NULL
    AND message_id IN (SELECT id FROM vitehub_comment_messages WHERE thread_id = NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER watch_drop_approvals_insert;
--> statement-breakpoint
CREATE TRIGGER watch_drop_approvals_insert AFTER INSERT ON drop_approvals
WHEN NEW.user_id IS NOT NULL BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, version, type, occurred_at)
  VALUES ('approval', NEW.drop_id, NEW.user_id, NEW.version, 'approval.granted', NEW.at);
  UPDATE watch_events SET activity_drop_id = NEW.drop_id WHERE seq = last_insert_rowid() AND type IS NOT NULL;
END;
--> statement-breakpoint
DROP TRIGGER watch_drop_approvals_update;
--> statement-breakpoint
CREATE TRIGGER watch_drop_approvals_update AFTER UPDATE OF version, at ON drop_approvals
WHEN NEW.user_id IS NOT NULL AND (NEW.version IS NOT OLD.version OR NEW.at IS NOT OLD.at OR NEW.user_id IS NOT OLD.user_id) BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, version, type, occurred_at)
  VALUES ('approval', NEW.drop_id, NEW.user_id, NEW.version, CASE WHEN NEW.version IS NOT OLD.version THEN 'approval.granted' END, NEW.at);
  UPDATE watch_events SET activity_drop_id = NEW.drop_id WHERE seq = last_insert_rowid() AND type IS NOT NULL;
END;
--> statement-breakpoint
DROP TRIGGER watch_drop_picks_insert;
--> statement-breakpoint
CREATE TRIGGER watch_drop_picks_insert AFTER INSERT ON drop_picks
WHEN NEW.user_id IS NOT NULL BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared, type, occurred_at)
  VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.voter = '', CASE WHEN NEW.voter = '' THEN 'decision.changed' END, NEW.at);
  UPDATE watch_events SET activity_drop_id = NEW.drop_id WHERE seq = last_insert_rowid() AND type IS NOT NULL;
END;
--> statement-breakpoint
DROP TRIGGER watch_drop_picks_update;
--> statement-breakpoint
CREATE TRIGGER watch_drop_picks_update AFTER UPDATE OF choices, images, at ON drop_picks
WHEN NEW.user_id IS NOT NULL AND (NEW.choices IS NOT OLD.choices OR NEW.text IS NOT OLD.text OR NEW.images IS NOT OLD.images OR NEW.at IS NOT OLD.at OR NEW.user_id IS NOT OLD.user_id) BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared, type, occurred_at)
  VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.voter = '', CASE WHEN NEW.voter = '' AND (NEW.choices IS NOT OLD.choices OR NEW.text IS NOT OLD.text OR NEW.images IS NOT OLD.images) THEN 'decision.changed' END, NEW.at);
  UPDATE watch_events SET activity_drop_id = NEW.drop_id WHERE seq = last_insert_rowid() AND type IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_picks_clear_activity AFTER DELETE ON drop_picks
WHEN OLD.voter = ''
  AND (json_array_length(OLD.choices) > 0 OR OLD.text <> '' OR json_array_length(OLD.images) > 0)
  AND EXISTS (SELECT 1 FROM drops WHERE id = OLD.drop_id) BEGIN
  INSERT INTO watch_events (kind, type, occurred_at)
  VALUES ('decision', 'decision.changed', CAST(round(unixepoch('subsec') * 1000) AS integer));
  UPDATE watch_events SET activity_drop_id = OLD.drop_id WHERE seq = last_insert_rowid();
END;
