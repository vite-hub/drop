import { defineDatabase } from "vite-hub/database"
import { commentsSchema } from "vite-hub/comments/database"
import type { DropAction, DropChoice } from "../../../shared/types.ts"
import { sql } from "drizzle-orm"
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { dropAgentSessions } from "./agent-feed"
import { agentDeliveries, agentEvents, agentPublications, agentTargets } from "./agent-mentions"
import { oldPushKeys, oldPushSubscriptions } from "./push"
import { quotaReservations } from "./quotas"
import { abuseReports } from "./trust"
import { skillSettings } from "./skills"
import { uiUsage } from "./usage"
import { reviewSubmissions } from "./review-submissions"
import { commentFieldSchemas, invitation, member, organization, subscription } from "./teams"
import { activityCursor, webhookAudit, webhookPolicies, webhookSends, webhooks } from "./webhooks"
import {
  blobCleanup,
  codeImages,
  commentAttachments,
  commentCleanup,
  dropFiles,
  dropLabels,
  dropRuntimeErrors,
  drops,
  dropTexts,
  dropViewers,
  dropViews,
  dropVersions,
  dropVisits,
  suggestionAcceptances,
} from "./drops"
import {
  deviceCode,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
} from "./oauth"

export const user = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    username: text("username"),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).default(false).notNull(),
    image: text("image"),
    role: text("role"),
    plan: text("plan", { enum: ["free", "pro", "unlimited"] }),
    shareApprovedAt: integer("share_approved_at"),
    githubCreatedAt: integer("github_created_at"),
    banned: integer("banned", { mode: "boolean" }).default(false),
    banReason: text("ban_reason"),
    banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
    stripeCustomerId: text("stripe_customer_id"),
    isAnonymous: integer("is_anonymous", { mode: "boolean" }).default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [uniqueIndex("user_username_idx").on(sql`lower(${table.username})`)],
)

export const dropPins = sqliteTable(
  "drop_pins",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    at: integer("at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.dropId] }), index("drop_pins_drop_idx").on(table.dropId)],
)

export const dropSeen = sqliteTable(
  "drop_seen",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => commentsSchema.vitehubCommentMessages.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.messageId] }),
    index("drop_seen_message_idx").on(table.messageId),
  ],
)

export const dropActions = sqliteTable(
  "drop_actions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    kind: text("kind").$type<DropAction["kind"]>().notNull(),
    agent: text("agent", { mode: "json" }).$type<DropAction["agent"]>(),
    at: integer("at").notNull(),
  },
  (table) => [index("drop_actions_drop_idx").on(table.dropId, table.id)],
)

export const commentReplySessions = sqliteTable("comment_reply_sessions", {
  messageId: text("message_id")
    .primaryKey()
    .references(() => commentsSchema.vitehubCommentMessages.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
})

export const commentReplyTargets = sqliteTable("comment_reply_targets", {
  messageId: text("message_id")
    .primaryKey()
    .references(() => commentsSchema.vitehubCommentMessages.id, { onDelete: "cascade" }),
  replyTo: text("reply_to").notNull(),
})

export const commentResolutionSessions = sqliteTable("comment_resolution_sessions", {
  threadId: text("thread_id")
    .primaryKey()
    .references(() => commentsSchema.vitehubCommentThreads.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  resolvedAt: integer("resolved_at").notNull(),
  url: text("url").notNull(),
})

export const watchEvents = sqliteTable(
  "watch_events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id")
      .notNull()
      .default(sql`(lower(hex(randomblob(12))))`),
    recordedAt: integer("recorded_at")
      .notNull()
      .default(sql`(unixepoch())`),
    kind: text("kind", { enum: ["comment", "decision", "approval"] }).notNull(),
    messageId: text("message_id").references(() => commentsSchema.vitehubCommentMessages.id, { onDelete: "cascade" }),
    dropId: text("drop_id").references(() => drops.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    version: integer("version"),
    shared: integer("shared", { mode: "boolean" }),
    type: text("type", { enum: ["comment.created", "approval.granted", "decision.changed"] }),
    occurredAt: integer("occurred_at"),
    activityDropId: text("activity_drop_id"),
    ownerId: text("owner_id"),
    teamId: text("team_id"),
    folderIds: text("folder_ids", { mode: "json" }).$type<string[]>(),
  },
  (table) => [
    index("watch_events_recorded").on(table.recordedAt),
    index("watch_events_message").on(table.messageId),
    index("watch_events_drop").on(table.dropId),
    index("watch_events_user").on(table.userId),
  ],
)

export const inboxFollows = sqliteTable(
  "inbox_follows",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dropId: text("folder_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    at: integer("at").notNull(),
    queue: integer("queue", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dropId] }),
    index("inbox_follows_folder_idx").on(table.dropId),
  ],
)

export const inboxTaskReceipts = sqliteTable(
  "inbox_task_receipts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    doneBy: text("done_by"),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(true),
    snoozedUntil: integer("snoozed_until"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dropId] }),
    index("inbox_tasks_wake_idx")
      .on(table.userId, table.snoozedUntil)
      .where(sql`${table.snoozedUntil} IS NOT NULL`),
  ],
)

export const inboxDeliveries = sqliteTable(
  "inbox_deliveries",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => commentsSchema.vitehubCommentMessages.id, { onDelete: "cascade" }),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["mention", "reply", "comment"] }).notNull(),
    folderId: text("folder_id").references(() => drops.id, { onDelete: "cascade" }),
    at: integer("at").notNull(),
    readAt: integer("read_at"),
    done: integer("done", { mode: "boolean" }),
    doneBy: text("done_by"),
    snoozedUntil: integer("snoozed_until"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.messageId] }),
    index("inbox_deliveries_wake_idx")
      .on(table.userId, table.snoozedUntil)
      .where(sql`${table.snoozedUntil} IS NOT NULL`),
    index("inbox_deliveries_user_at_idx").on(table.userId, table.at),
    index("inbox_deliveries_user_drop_idx").on(table.userId, table.dropId, table.at),
    index("inbox_deliveries_message_idx").on(table.messageId),
    index("inbox_deliveries_drop_idx").on(table.dropId),
    index("inbox_deliveries_folder_idx").on(table.folderId),
  ],
)

export const inboxMessages = sqliteTable(
  "inbox_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recipientId: text("recipient_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["message", "share", "review"] }).notNull(),
    accessRole: text("access_role"),
    accessState: text("access_state"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    dropId: text("drop_id").references(() => drops.id, { onDelete: "set null" }),
    link: text("link"),
    agent: text("agent"),
    actor: text("actor", { mode: "json" }).$type<{ id: string; name?: string; via?: string; model?: string }>(),
    createdAt: integer("created_at").notNull(),
    readAt: integer("read_at"),
    done: integer("done", { mode: "boolean" }),
    doneBy: text("done_by"),
    snoozedUntil: integer("snoozed_until"),
    senderDone: integer("sender_done", { mode: "boolean" }),
  },
  (table) => [
    index("inbox_messages_wake_idx")
      .on(table.recipientId, table.snoozedUntil)
      .where(sql`${table.snoozedUntil} IS NOT NULL`),
    index("inbox_messages_recipient_idx").on(table.recipientId, table.createdAt),
    index("inbox_messages_conversation_idx").on(table.conversationId, table.createdAt),
    index("inbox_messages_sender_idx").on(table.senderId),
    index("inbox_messages_drop_idx").on(table.dropId),
  ],
)

export const dropApprovals = sqliteTable("drop_approvals", {
  dropId: text("drop_id")
    .primaryKey()
    .references(() => drops.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  version: integer("version").notNull(),
  at: integer("at").notNull(),
})

export const dropPicks = sqliteTable(
  "drop_picks",
  {
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    voter: text("voter").notNull().default(""),
    answerId: text("answer_id"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    choices: text("choices", { mode: "json" }).$type<DropChoice[]>().notNull(),
    text: text("text"),
    images: text("images", { mode: "json" }).$type<string[]>(),
    question: text("question").notNull(),
    version: integer("version").notNull(),
    at: integer("at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.dropId, table.questionId, table.voter] })],
)

export const dropPickMessages = sqliteTable(
  "drop_pick_messages",
  {
    id: text("id").primaryKey(),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    shared: integer("shared", { mode: "boolean" }).notNull().default(false),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agent: text("agent", { mode: "json" }).$type<{ id: string; name?: string; via?: string; thread?: string }>(),
    body: text("body").notNull(),
    mentions: text("mentions", { mode: "json" }).$type<string[]>(),
    mentionNames: text("mention_names", { mode: "json" }).$type<Record<string, string>>(),
    images: text("images", { mode: "json" }).$type<string[]>(),
    version: integer("version").notNull(),
    at: integer("at").notNull(),
    editedAt: integer("edited_at"),
    replyTo: text("reply_to"),
  },
  (table) => [index("drop_pick_messages_question_idx").on(table.dropId, table.questionId, table.at)],
)

export const inboxPickMentions = sqliteTable(
  "inbox_pick_mentions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => dropPickMessages.id, { onDelete: "cascade" }),
    readAt: integer("read_at"),
    done: integer("done", { mode: "boolean" }),
    doneBy: text("done_by"),
    snoozedUntil: integer("snoozed_until"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.messageId] }),
    index("inbox_pick_mentions_message_idx").on(table.messageId),
    index("inbox_pick_mentions_wake_idx")
      .on(table.userId, table.snoozedUntil)
      .where(sql`${table.snoozedUntil} IS NOT NULL`),
  ],
)

export const dropPickResolutions = sqliteTable(
  "drop_pick_resolutions",
  {
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    shared: integer("shared", { mode: "boolean" }).notNull().default(false),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agent: text("agent", { mode: "json" }).$type<{ id: string; name?: string; via?: string; thread?: string }>(),
    at: integer("at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.dropId, table.questionId, table.shared] })],
)

export const dropDecisionKeys = sqliteTable(
  "drop_decision_keys",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.key] }),
    uniqueIndex("drop_decision_keys_drop_idx").on(table.dropId),
  ],
)

export const dropQueueTasks = sqliteTable(
  "drop_queue_tasks",
  {
    dropId: text("drop_id")
      .notNull()
      .references(() => drops.id, { onDelete: "cascade" }),
    taskId: text("task_id").notNull(),
    title: text("title").notNull(),
    options: text("options", { mode: "json" }).$type<string[]>().notNull(),
    firstVersion: integer("first_version").notNull(),
    lastVersion: integer("last_version").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.dropId, table.taskId] }),
    index("drop_queue_tasks_last_idx").on(table.dropId, table.lastVersion),
  ],
)

export const dropQueueScans = sqliteTable("drop_queue_scans", {
  dropId: text("drop_id")
    .primaryKey()
    .references(() => drops.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
})

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    impersonatedBy: text("impersonated_by"),
    activeOrganizationId: text("active_organization_id"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
)

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
)

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
)

export interface UploadFile {
  path: string
  size: number
  hashes: string[]
  blobKey: string
  reused: boolean
}

export const appUploads = sqliteTable("app_uploads", {
  id: text("id").primaryKey(),
  userId: text("user_id").unique(),
  expiresAt: integer("expires_at").notNull(),
  busyUntil: integer("busy_until").notNull().default(0),
  files: text("files", { mode: "json" }).$type<UploadFile[]>().notNull(),
  cursor: integer("cursor").notNull().default(0),
  uploadId: text("upload_id"),
  parts: text("parts", { mode: "json" }).$type<{ etag: string; partNumber: number }[]>().notNull(),
})

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
})

export {
  dropAgentSessions,
  commentFieldSchemas,
  activityCursor,
  webhookAudit,
  webhookPolicies,
  webhookSends,
  webhooks,
  invitation,
  member,
  organization,
  subscription,
  quotaReservations,
  abuseReports,
  skillSettings,
  uiUsage,
  reviewSubmissions,
  blobCleanup,
  codeImages,
  commentAttachments,
  commentCleanup,
  dropFiles,
  dropLabels,
  dropRuntimeErrors,
  drops,
  dropTexts,
  dropViewers,
  dropViews,
  dropVersions,
  dropVisits,
  suggestionAcceptances,
  deviceCode,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  oldPushKeys,
  oldPushSubscriptions,
}

export default defineDatabase({
  schema: {
    agentTargets,
    agentPublications,
    agentDeliveries,
    agentEvents,
    dropAgentSessions,
    appUploads,
    quotaReservations,
    abuseReports,
    skillSettings,
    reviewSubmissions,
    account,
    blobCleanup,
    codeImages,
    commentAttachments,
    commentCleanup,
    commentFieldSchemas,
    dropActions,
    commentReplySessions,
    commentReplyTargets,
    commentResolutionSessions,
    watchEvents,
    activityCursor,
    webhookAudit,
    webhookPolicies,
    webhookSends,
    webhooks,
    inboxDeliveries,
    inboxFollows,
    inboxMessages,
    inboxPickMentions,
    inboxTaskReceipts,
    dropApprovals,
    dropDecisionKeys,
    dropFiles,
    dropLabels,
    dropPickMessages,
    dropPickResolutions,
    dropPicks,
    dropPins,
    dropQueueScans,
    dropQueueTasks,
    dropRuntimeErrors,
    drops,
    dropSeen,
    dropTexts,
    dropViewers,
    dropViews,
    dropVersions,
    dropVisits,
    suggestionAcceptances,
    deviceCode,
    invitation,
    jwks,
    member,
    oauthAccessToken,
    oauthClient,
    oauthClientAssertion,
    oauthClientResource,
    oauthConsent,
    oauthRefreshToken,
    oauthResource,
    organization,
    oldPushKeys,
    oldPushSubscriptions,
    rateLimit,
    session,
    subscription,
    uiUsage,
    user,
    verification,
  },
})
