CREATE TABLE `watch_events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`id` text DEFAULT (lower(hex(randomblob(12)))) NOT NULL,
	`recorded_at` integer DEFAULT (unixepoch()) NOT NULL,
	`kind` text NOT NULL,
	`message_id` text,
	`drop_id` text,
	`user_id` text,
	`version` integer,
	`shared` integer,
	CONSTRAINT `fk_watch_events_message_id_vitehub_comment_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `vitehub_comment_messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watch_events_drop_id_drops_id_fk` FOREIGN KEY (`drop_id`) REFERENCES `drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watch_events_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `watch_events_recorded` ON `watch_events` (`recorded_at`);--> statement-breakpoint
CREATE INDEX `watch_events_message` ON `watch_events` (`message_id`);--> statement-breakpoint
CREATE INDEX `watch_events_drop` ON `watch_events` (`drop_id`);--> statement-breakpoint
CREATE INDEX `watch_events_user` ON `watch_events` (`user_id`);
--> statement-breakpoint
CREATE TRIGGER watch_vitehub_comment_messages_insert AFTER INSERT ON vitehub_comment_messages
WHEN NEW.actor IS NULL BEGIN
  INSERT INTO watch_events (kind, message_id) VALUES ('comment', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER watch_vitehub_comment_messages_update AFTER UPDATE OF body, edited_at ON vitehub_comment_messages
WHEN NEW.actor IS NULL AND (NEW.body IS NOT OLD.body OR NEW.edited_at IS NOT OLD.edited_at) BEGIN
  INSERT INTO watch_events (kind, message_id) VALUES ('comment', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_approvals_insert AFTER INSERT ON drop_approvals
WHEN NEW.user_id IS NOT NULL BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, version) VALUES ('approval', NEW.drop_id, NEW.user_id, NEW.version);
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_approvals_update AFTER UPDATE OF version, at ON drop_approvals
WHEN NEW.user_id IS NOT NULL AND (NEW.version IS NOT OLD.version OR NEW.at IS NOT OLD.at OR NEW.user_id IS NOT OLD.user_id) BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, version) VALUES ('approval', NEW.drop_id, NEW.user_id, NEW.version);
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_picks_insert AFTER INSERT ON drop_picks
WHEN NEW.user_id IS NOT NULL BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared) VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.voter = '');
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_picks_update AFTER UPDATE OF choices, images, at ON drop_picks
WHEN NEW.user_id IS NOT NULL AND (NEW.choices IS NOT OLD.choices OR NEW.text IS NOT OLD.text OR NEW.images IS NOT OLD.images OR NEW.at IS NOT OLD.at OR NEW.user_id IS NOT OLD.user_id) BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared) VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.voter = '');
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_pick_messages_insert AFTER INSERT ON drop_pick_messages
WHEN NEW.agent IS NULL AND NEW.user_id IS NOT NULL BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared) VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.shared);
END;
--> statement-breakpoint
CREATE TRIGGER watch_drop_pick_messages_update AFTER UPDATE OF body, edited_at ON drop_pick_messages
WHEN NEW.agent IS NULL AND NEW.user_id IS NOT NULL AND (NEW.body IS NOT OLD.body OR NEW.edited_at IS NOT OLD.edited_at) BEGIN
  INSERT INTO watch_events (kind, drop_id, user_id, shared) VALUES ('decision', NEW.drop_id, NEW.user_id, NEW.shared);
END;
