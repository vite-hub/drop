import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { WebhookEvent, WebhookPausedReason, WebhookPolicy } from "../../../shared/webhooks.ts"
import { organization } from "./teams"

export const webhooks = sqliteTable(
  "webhooks",
  {
    id: text("id").primaryKey(),
    ownerKind: text("owner_kind", { enum: ["user", "team"] }).notNull(),
    ownerId: text("owner_id").notNull(),
    managerId: text("manager_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    host: text("host").notNull(),
    url: text("url").notNull(),
    secret: text("secret").notNull(),
    nextSecret: text("next_secret"),
    secretShown: integer("secret_shown", { mode: "boolean" }).notNull().default(false),
    events: text("events", { mode: "json" }).$type<WebhookEvent[]>().notNull(),
    scopeKind: text("scope_kind", { enum: ["drop", "folder", "all"] }).notNull(),
    scopeId: text("scope_id"),
    state: text("state", { enum: ["draft", "active", "paused"] }).notNull(),
    pausedReason: text("paused_reason").$type<WebhookPausedReason>(),
    revision: integer("revision").notNull().default(1),
    verifiedRevision: integer("verified_revision"),
    codeHash: text("code_hash"),
    codeRevision: integer("code_revision"),
    codeExpiresAt: integer("code_expires_at"),
    codeAttempts: integer("code_attempts").notNull().default(0),
    cursor: integer("cursor"),
    endpointId: text("endpoint_id"),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    activatedAt: integer("activated_at"),
  },
  (table) => [
    index("webhooks_owner_idx").on(table.ownerKind, table.ownerId),
    index("webhooks_state_idx").on(table.state),
  ],
)

export const webhookPolicies = sqliteTable("webhook_policies", {
  teamId: text("team_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  policy: text("policy").$type<WebhookPolicy>().notNull(),
  delegates: text("delegates", { mode: "json" }).$type<string[]>().notNull(),
  hosts: text("hosts", { mode: "json" }).$type<string[]>().notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: integer("updated_at").notNull(),
})

export const webhookAttempts = sqliteTable(
  "webhook_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerKey: text("owner_key").notNull(),
    actorId: text("actor_id").notNull(),
    host: text("host").notNull(),
    at: integer("at").notNull(),
  },
  (table) => [
    index("webhook_attempts_owner_idx").on(table.ownerKey, table.at),
    index("webhook_attempts_actor_idx").on(table.actorId, table.host, table.at),
  ],
)

export const webhookAudit = sqliteTable(
  "webhook_audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    webhookId: text("webhook_id").notNull(),
    ownerKind: text("owner_kind", { enum: ["user", "team"] }).notNull(),
    ownerId: text("owner_id").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    detail: text("detail", { mode: "json" }).$type<Record<string, unknown>>(),
    at: integer("at").notNull(),
  },
  (table) => [
    index("webhook_audit_webhook_idx").on(table.webhookId, table.at),
    index("webhook_audit_owner_idx").on(table.ownerKind, table.ownerId, table.at),
  ],
)

export const activityCursor = sqliteTable("activity_cursor", {
  name: text("name").primaryKey(),
  seq: integer("seq").notNull(),
  updatedAt: integer("updated_at").notNull(),
})

export const webhookSends = sqliteTable(
  "webhook_sends",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    webhookId: text("webhook_id").notNull(),
    at: integer("at").notNull(),
  },
  (table) => [
    index("webhook_sends_webhook_idx").on(table.webhookId, table.at),
    index("webhook_sends_at_idx").on(table.at),
  ],
)
