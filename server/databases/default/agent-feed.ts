import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { drops } from "./drops"
import { user } from "./index"

// Unused since agent sessions were replaced by the chat: AGENTS.md says why the table stays.
export const dropAgentSessions = sqliteTable(
  "drop_agent_sessions",
  {
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    session: text("session").notNull(),
    harness: text("harness"),
    lastPublishedAt: integer("last_published_at"),
    pickedBy: text("picked_by", { enum: ["owner", "agent"] }),
    pickedAt: integer("picked_at"),
  },
  (table) => [primaryKey({ columns: [table.dropId, table.session] })],
)
