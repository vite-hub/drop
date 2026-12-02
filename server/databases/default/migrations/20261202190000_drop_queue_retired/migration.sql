-- ::queue was retired for the folder review. The Worker still running during deploy reads these tables only on
-- GET /api/drops/:id/queue-history, which fails until the new Worker is live. Answers in drop_answers stay.
DROP INDEX IF EXISTS `drop_queue_tasks_last_idx`;
--> statement-breakpoint
DROP TABLE IF EXISTS `drop_queue_tasks`;
--> statement-breakpoint
DROP TABLE IF EXISTS `drop_queue_scans`;
