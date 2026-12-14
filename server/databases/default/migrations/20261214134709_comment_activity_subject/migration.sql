-- A screenshot anchors the comment. The thread's subject owns the activity.
DROP TRIGGER watch_vitehub_comment_messages_insert;
--> statement-breakpoint
CREATE TRIGGER watch_vitehub_comment_messages_insert AFTER INSERT ON vitehub_comment_messages
WHEN NEW.actor IS NULL BEGIN
  INSERT INTO watch_events (kind, message_id, occurred_at) VALUES ('comment', NEW.id, NEW.created_at);
  UPDATE watch_events SET (type, activity_drop_id) = (
    SELECT 'comment.created', subject_id FROM vitehub_comment_threads
    WHERE id = NEW.thread_id AND subject_kind IN ('drop', 'site')
  )
  WHERE seq = last_insert_rowid();
END;
--> statement-breakpoint
DROP TRIGGER watch_vitehub_comment_threads_insert;
--> statement-breakpoint
-- The first message can be inserted before its thread in the same batch.
CREATE TRIGGER watch_vitehub_comment_threads_insert AFTER INSERT ON vitehub_comment_threads
WHEN NEW.subject_kind IN ('drop', 'site') BEGIN
  UPDATE watch_events SET type = 'comment.created', activity_drop_id = NEW.subject_id
  WHERE kind = 'comment' AND activity_drop_id IS NULL
    AND message_id IN (SELECT id FROM vitehub_comment_messages WHERE thread_id = NEW.id);
END;
