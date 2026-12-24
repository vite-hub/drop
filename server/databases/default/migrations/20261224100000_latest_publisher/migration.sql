-- Route new feedback at insert time. A direct mention overrides the publisher.
DROP TRIGGER agent_comment_added;
--> statement-breakpoint
CREATE TRIGGER agent_comment_added AFTER INSERT ON vitehub_comment_messages
WHEN NEW.author_id NOT LIKE 'guest:%' BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, comment)
  SELECT a.id, a.id, NEW.id, coalesce(t.revision,d.version), NEW.created_at, t.n
  FROM vitehub_comment_threads t JOIN drops d ON d.id = t.subject_id JOIN agent_targets a ON a.drop_id = d.id
  WHERE t.id = NEW.thread_id AND t.subject_kind IN ('drop','site')
    AND CASE WHEN EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      THEN a.user_id = NEW.author_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      ELSE NEW.actor IS NULL AND a.id = coalesce(
        (SELECT agent_id FROM agent_publications WHERE drop_id = d.id AND version = d.version),
        (SELECT json_extract(actor,'$.id') FROM vitehub_comment_messages
          WHERE thread_id = NEW.thread_id AND actor IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM agent_publications WHERE drop_id = d.id)
          ORDER BY rowid DESC LIMIT 1)) END;
END;
--> statement-breakpoint
DROP TRIGGER agent_thread_added;
--> statement-breakpoint
-- The first message may be inserted before its thread.
CREATE TRIGGER agent_thread_added AFTER INSERT ON vitehub_comment_threads
WHEN NEW.subject_kind IN ('drop','site') BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, comment)
  SELECT a.id, a.id, m.id, coalesce(NEW.revision,d.version), m.created_at, NEW.n
  FROM vitehub_comment_messages m JOIN drops d ON d.id = NEW.subject_id JOIN agent_targets a ON a.drop_id = d.id
  WHERE m.thread_id = NEW.id AND m.author_id NOT LIKE 'guest:%'
    AND CASE WHEN EXISTS (SELECT value FROM json_each(coalesce(json_extract(m.mentions,'$.mentions'),m.mentions)) WHERE value LIKE 'agent:%')
      THEN a.user_id = m.author_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(m.mentions,'$.mentions'),m.mentions)) WHERE value LIKE 'agent:%')
      ELSE m.actor IS NULL AND a.id = (SELECT agent_id FROM agent_publications WHERE drop_id = d.id AND version = d.version) END;
END;
--> statement-breakpoint
DROP TRIGGER agent_question_added;
--> statement-breakpoint
CREATE TRIGGER agent_question_added AFTER INSERT ON drop_pick_messages
WHEN NEW.user_id IS NOT NULL BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.id, NEW.version, NEW.at, NEW.question_id, NEW.shared
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id
    AND CASE WHEN EXISTS (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      THEN a.user_id = NEW.user_id AND a.id IN (SELECT value FROM json_each(coalesce(json_extract(NEW.mentions,'$.mentions'),NEW.mentions)) WHERE value LIKE 'agent:%')
      ELSE NEW.agent IS NULL AND a.id = coalesce(
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version),
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = NEW.shared AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1)) END;
END;
--> statement-breakpoint
DROP TRIGGER agent_vote_added;
--> statement-breakpoint
CREATE TRIGGER agent_vote_added AFTER INSERT ON drop_picks
WHEN NEW.answer_id IS NOT NULL BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.answer_id, NEW.version, NEW.at, NEW.question_id, NEW.voter = ''
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id AND a.id = coalesce(
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version),
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = (NEW.voter = '') AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1));
END;
--> statement-breakpoint
DROP TRIGGER agent_vote_changed;
--> statement-breakpoint
CREATE TRIGGER agent_vote_changed AFTER UPDATE OF answer_id ON drop_picks
WHEN NEW.answer_id IS NOT NULL AND NEW.answer_id IS NOT OLD.answer_id BEGIN
  INSERT INTO agent_deliveries (recipient, agent_id, message_id, version, at, question, shared)
  SELECT a.id, a.id, NEW.answer_id, NEW.version, NEW.at, NEW.question_id, NEW.voter = ''
  FROM agent_targets a WHERE a.drop_id = NEW.drop_id AND a.id = coalesce(
        (SELECT agent_id FROM agent_publications WHERE drop_id = NEW.drop_id AND version = NEW.version),
        (SELECT json_extract(agent,'$.id') FROM drop_pick_messages
          WHERE drop_id = NEW.drop_id AND version = NEW.version AND question_id = NEW.question_id
            AND shared = (NEW.voter = '') AND agent IS NOT NULL ORDER BY rowid DESC LIMIT 1));
END;
