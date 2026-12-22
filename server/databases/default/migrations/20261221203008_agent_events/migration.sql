CREATE TABLE `agent_events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`delivery` text NOT NULL UNIQUE,
	`at` integer NOT NULL,
	CONSTRAINT `fk_agent_events_delivery_agent_deliveries_id_fk` FOREIGN KEY (`delivery`) REFERENCES `agent_deliveries`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TRIGGER agent_event_added AFTER INSERT ON agent_deliveries WHEN NEW.acknowledged_at IS NULL BEGIN
  INSERT INTO agent_events (delivery, at) VALUES (NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;
--> statement-breakpoint
CREATE TRIGGER agent_event_renewed AFTER UPDATE OF agent_id, acknowledged_at ON agent_deliveries
WHEN NEW.acknowledged_at IS NULL AND (OLD.acknowledged_at IS NOT NULL OR NEW.agent_id IS NOT OLD.agent_id) BEGIN
  DELETE FROM agent_events WHERE delivery = NEW.id;
  INSERT INTO agent_events (delivery, at) VALUES (NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
END;
