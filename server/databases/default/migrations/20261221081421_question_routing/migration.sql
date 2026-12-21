ALTER TABLE `drop_pick_messages` ADD `mention_names` text;--> statement-breakpoint
ALTER TABLE `drop_picks` ADD `answer_id` text;
--> statement-breakpoint
-- Capture the recipient when the reply commits. Edits and deletions must never
-- turn an old reply into work for whichever agent happens to precede it now.
CREATE TRIGGER agent_comment_added AFTER INSERT ON vitehub_comment_messages
WHEN NEW.actor IS NULL AND NEW.author_id NOT LIKE 'guest:%' BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, comment)
  SELECT a.id, a.id, NEW.id, coalesce(t.revision,d.version), NEW.created_at, t.n
  FROM vitehub_comment_threads t JOIN drops d ON d.id = t.subject_id JOIN agent_targets a ON a.drop_id = d.id
  WHERE t.id = NEW.thread_id AND t.subject_kind IN ('drop','site')
    AND CASE WHEN EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      THEN a.user_id = NEW.author_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      ELSE a.id = (SELECT json_extract(actor,'$.id') FROM vitehub_comment_messages
        WHERE thread_id = NEW.thread_id AND actor IS NOT NULL ORDER BY rowid DESC LIMIT 1) END;
END;
--> statement-breakpoint
-- ViteHub can insert a thread's first message before its thread.
CREATE TRIGGER agent_thread_added AFTER INSERT ON vitehub_comment_threads
WHEN NEW.subject_kind IN ('drop','site') BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, comment)
  SELECT a.id, a.id, m.id, coalesce(NEW.revision,d.version), m.created_at, NEW.n
  FROM vitehub_comment_messages m JOIN agent_targets a ON a.user_id = m.author_id JOIN drops d ON d.id = a.drop_id
  WHERE m.thread_id = NEW.id AND a.drop_id = NEW.subject_id AND m.actor IS NULL
    AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(m.mentions,'$.mentions'),m.mentions)) WHERE value LIKE 'agent:%');
END;
--> statement-breakpoint
CREATE TRIGGER agent_comment_edited AFTER UPDATE OF mentions ON vitehub_comment_messages
WHEN NEW.actor IS NULL AND NEW.mentions IS NOT OLD.mentions AND (
  EXISTS (SELECT value FROM json_each(coalesce(json_extract(OLD.mentions,'$.mentions'),OLD.mentions)) WHERE value LIKE 'agent:%') OR EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')) BEGIN
  UPDATE agent_deliveries SET acknowledged_at = 0, claimed_at = NULL, receipt = NULL
    WHERE recipient IN (SELECT id FROM agent_targets WHERE drop_id = (SELECT subject_id FROM vitehub_comment_threads WHERE id = NEW.thread_id))
      AND message_id = NEW.id AND acknowledged_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions))
        WHERE value IN (recipient,agent_id));
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, comment)
  SELECT a.id, a.id, NEW.id, coalesce(t.revision,d.version), NEW.created_at, t.n
  FROM vitehub_comment_threads t JOIN drops d ON d.id = t.subject_id JOIN agent_targets a ON a.drop_id = d.id
  WHERE t.id = NEW.thread_id AND t.subject_kind IN ('drop','site')
    AND a.user_id = NEW.author_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
    AND NOT EXISTS (SELECT 1 FROM agent_deliveries r
      WHERE r.agent_id = a.id AND r.message_id = NEW.id AND r.acknowledged_at IS NOT 0)
  ON CONFLICT(recipient,message_id) DO UPDATE SET agent_id = excluded.agent_id, acknowledged_at = NULL
    WHERE agent_deliveries.acknowledged_at = 0;
END;
--> statement-breakpoint
CREATE TRIGGER agent_question_added AFTER INSERT ON drop_pick_messages
WHEN NEW.agent IS NULL AND NEW.user_id IS NOT NULL BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.id, NEW.version, NEW.at, NEW.question_id, NEW.shared
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id
    AND CASE WHEN EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      THEN a.user_id = NEW.user_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      ELSE a.id = coalesce(
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = NEW.shared AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1),
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version)) END;
END;
--> statement-breakpoint
CREATE TRIGGER agent_question_edited AFTER UPDATE OF mentions ON drop_pick_messages
WHEN NEW.agent IS NULL AND NEW.mentions IS NOT OLD.mentions AND (
  EXISTS (SELECT value FROM json_each(coalesce(json_extract(OLD.mentions,'$.mentions'),OLD.mentions)) WHERE value LIKE 'agent:%') OR EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')) BEGIN
  UPDATE agent_deliveries SET acknowledged_at = 0, claimed_at = NULL, receipt = NULL
    WHERE recipient IN (SELECT id FROM agent_targets WHERE drop_id = NEW.drop_id)
      AND message_id = NEW.id AND acknowledged_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions))
        WHERE value IN (recipient,agent_id));
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.id, NEW.version, NEW.at, NEW.question_id, NEW.shared
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id
    AND a.user_id = NEW.user_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
    AND NOT EXISTS (SELECT 1 FROM agent_deliveries r
      WHERE r.agent_id = a.id AND r.message_id = NEW.id AND r.acknowledged_at IS NOT 0)
  ON CONFLICT(recipient,message_id) DO UPDATE SET agent_id = excluded.agent_id, acknowledged_at = NULL
    WHERE agent_deliveries.acknowledged_at = 0;
END;
--> statement-breakpoint
CREATE TRIGGER agent_vote_added AFTER INSERT ON drop_picks
WHEN NEW.answer_id IS NOT NULL BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.answer_id, NEW.version, NEW.at, NEW.question_id, NEW.voter = ''
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id AND a.id = coalesce(
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = (NEW.voter = '') AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1),
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version));
END;
--> statement-breakpoint
CREATE TRIGGER agent_vote_changed AFTER UPDATE OF answer_id ON drop_picks
WHEN NEW.answer_id IS NOT NULL AND NEW.answer_id IS NOT OLD.answer_id BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.answer_id, NEW.version, NEW.at, NEW.question_id, NEW.voter = ''
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id AND a.id = coalesce(
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = (NEW.voter = '') AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1),
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version));
END;
--> statement-breakpoint
CREATE TRIGGER agent_thread_closed AFTER UPDATE OF status ON vitehub_comment_threads
WHEN NEW.status = 'resolved' BEGIN
  UPDATE agent_deliveries SET acknowledged_at = NEW.resolved_at
    WHERE recipient IN (SELECT id FROM agent_targets WHERE drop_id = NEW.subject_id)
      AND message_id IN (SELECT id FROM vitehub_comment_messages WHERE thread_id = NEW.id)
      AND coalesce(acknowledged_at, 0) = 0;
END;
--> statement-breakpoint
CREATE TRIGGER agent_question_closed AFTER INSERT ON drop_pick_resolutions BEGIN
  UPDATE agent_deliveries SET acknowledged_at = NEW.at
    WHERE agent_id IN (SELECT id FROM agent_targets WHERE drop_id = NEW.drop_id)
      AND version = (SELECT version FROM drops WHERE id = NEW.drop_id)
      AND question = NEW.question_id AND shared = NEW.shared AND coalesce(acknowledged_at, 0) = 0;
END;
