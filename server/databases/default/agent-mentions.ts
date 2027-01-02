import { sql } from "drizzle-orm"
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { drops } from "./drops"
import { user } from "./index"

export const agentTargets = sqliteTable(
  "agent_targets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    keyHash: text("key_hash").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    uniqueIndex("agent_targets_session").on(t.userId, t.keyHash, t.dropId),
    index("agent_targets_drop").on(t.dropId, t.userId),
  ],
)

export const agentListeners = sqliteTable("agent_listeners", {
  key: text("key").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
})

export const agentListening = sqliteTable("agent_listening", {
  keyHash: text("key_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  until: integer("until").notNull(),
})

const target = (column: string) =>
  text(column)
    .notNull()
    .references(() => agentTargets.id, { onDelete: "cascade" })

export const agentPublications = sqliteTable(
  "agent_publications",
  {
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    agentId: target("agent_id"),
  },
  (t) => [primaryKey({ columns: [t.dropId, t.version] }), index("agent_publications_agent").on(t.agentId)],
)

export const agentDeliveries = sqliteTable(
  "agent_deliveries",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    recipient: target("recipient"),
    agentId: target("agent_id"),
    messageId: text("message_id").notNull(),
    version: integer("version").notNull(),
    comment: integer("comment"),
    question: text("question"),
    shared: integer("shared", { mode: "boolean" }),
    at: integer("at").notNull(),
    receipt: text("receipt"),
    claimedAt: integer("claimed_at"),
    acknowledgedAt: integer("acknowledged_at"),
  },
  (t) => [
    uniqueIndex("agent_deliveries_message").on(t.recipient, t.messageId),
    index("agent_deliveries_agent").on(t.agentId, t.acknowledgedAt),
  ],
)

export const agentEvents = sqliteTable("agent_events", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  delivery: text("delivery")
    .notNull()
    .unique()
    .references(() => agentDeliveries.id, { onDelete: "cascade" }),
  at: integer("at").notNull(),
})
