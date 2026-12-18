import { sql } from "drizzle-orm"
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { EVENT_KINDS, NOTICE_STATUSES } from "everyplace-connect/protocol"
import { drops } from "./drops"
import { user } from "./index"

export const agentFeedEvents = sqliteTable(
  "agent_feed_events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id")
      .notNull()
      .unique()
      .default(sql`(lower(hex(randomblob(12))))`),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: EVENT_KINDS }).notNull(),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    messageId: text("message_id"),
    questionId: text("question_id"),
    actionId: text("action_id"),
    session: text("session"),
    project: text("project"),
    createdAt: integer("created_at").notNull(),
    status: text("status", { enum: NOTICE_STATUSES }).notNull().default("sent"),
    via: text("via"),
    returnedAt: integer("returned_at"),
    takenBy: text("taken_by"),
    declined: text("declined", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`('[]')`),
    ackedAt: integer("acked_at"),
  },
  (table) => [
    index("agent_feed_events_owner").on(table.ownerId, table.status, table.seq),
    index("agent_feed_events_drop").on(table.dropId),
    uniqueIndex("agent_feed_events_message").on(table.messageId),
    uniqueIndex("agent_feed_events_pending_start")
      .on(table.dropId, table.ownerId)
      .where(sql`${table.kind} = 'start' and ${table.status} in ('sent', 'queued', 'working')`),
  ],
)

export const agentMachines = sqliteTable(
  "agent_machines",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    machine: text("machine").notNull(),
    lastPollAt: integer("last_poll_at").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    allowStart: integer("allow_start", { mode: "boolean" }).notNull().default(true),
    starts: integer("starts", { mode: "boolean" }),
    clientId: text("client_id"),
    machineId: text("machine_id"),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.machine] }),
    uniqueIndex("agent_machines_machine_id").on(table.ownerId, table.machineId),
  ],
)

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
  (table) => [primaryKey({ columns: [table.dropId, table.ownerId, table.session] })],
)

export const agentFeedListeners = sqliteTable(
  "agent_feed_listeners",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    listener: text("listener").notNull(),
    starts: integer("starts", { mode: "boolean" }).notNull(),
    until: integer("until").notNull(),
    projects: text("projects", { mode: "json" }).$type<string[]>(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.listener] })],
)
