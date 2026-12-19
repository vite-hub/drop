-- Agent sessions and the Everyplace feed are gone: their rows go with them, nothing is copied.
-- The triggers on drops write into drop_agent_sessions, so they go first or every publish would fail.
-- drop_agent_sessions stays, unused: its triggers fed it from drops, so ViteHub counts dropping or emptying it as data
-- loss even on a fresh database, and `pnpm db:migrate` on Netlify, Vercel and Deno would refuse.
DROP TRIGGER IF EXISTS `drop_agent_sessions_insert`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `drop_agent_sessions_publish`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `drop_agent_session_started`;--> statement-breakpoint
DELETE FROM `vitehub_comment_messages` WHERE `thread_id` IN (SELECT `id` FROM `vitehub_comment_threads` WHERE `subject_kind` = 'agent');--> statement-breakpoint
DELETE FROM `vitehub_comment_threads` WHERE `subject_kind` = 'agent';--> statement-breakpoint
DELETE FROM `vitehub_comment_counters` WHERE `scope` LIKE 'agent:%';--> statement-breakpoint
DROP INDEX IF EXISTS `agent_feed_events_owner`;--> statement-breakpoint
DROP INDEX IF EXISTS `agent_feed_events_drop`;--> statement-breakpoint
DROP INDEX IF EXISTS `agent_feed_events_message`;--> statement-breakpoint
DROP INDEX IF EXISTS `agent_feed_events_pending_start`;--> statement-breakpoint
DROP TABLE IF EXISTS `agent_feed_events`;--> statement-breakpoint
DROP TABLE IF EXISTS `agent_feed_listeners`;