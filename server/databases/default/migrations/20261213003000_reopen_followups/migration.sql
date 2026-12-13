ALTER TABLE suggestion_acceptances ADD COLUMN thread_updated_at integer;
--> statement-breakpoint
-- ViteHub updates the thread timestamp and inserts the message in the same batch.
CREATE TRIGGER drop_reopen_followup AFTER INSERT ON vitehub_comment_messages
WHEN NEW.actor IS NULL BEGIN
  UPDATE vitehub_comment_threads
  SET status = 'open', resolved_at = NULL, resolved_by = NULL
  WHERE id = NEW.thread_id AND subject_kind IN ('drop', 'site')
    AND status = 'resolved' AND coalesce(resolved_at, 0) < NEW.created_at;
END;
--> statement-breakpoint
UPDATE vitehub_comment_threads
SET status = 'open', resolved_at = NULL, resolved_by = NULL
WHERE subject_kind IN ('drop', 'site') AND status = 'resolved' AND resolved_at IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM vitehub_comment_messages AS message
    WHERE message.thread_id = vitehub_comment_threads.id AND message.actor IS NULL
      AND message.created_at > vitehub_comment_threads.resolved_at
  );
