import * as v from "valibot"

export const WEBHOOK_EVENTS = ["comment.created", "approval.granted", "decision.changed"] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export const WEBHOOK_EVENT_INFO: Record<WebhookEvent, { label: string; when: string; excludes: string }> = {
  "comment.created": { label: "Comments", when: "A new message or reply", excludes: "Edits and agents" },
  "approval.granted": { label: "Approvals", when: "A version is approved", excludes: "The same approval again" },
  "decision.changed": { label: "Decisions", when: "The shared answer changes", excludes: "Individual votes" },
}

export const WEBHOOK_TEMPLATES = {
  review: ["approval.granted", "decision.changed"],
  comments: ["comment.created"],
  activity: [...WEBHOOK_EVENTS],
} as const satisfies Record<string, readonly WebhookEvent[]>

export const WEBHOOK_POLICIES = ["disabled", "admins", "delegates", "all"] as const
export type WebhookPolicy = (typeof WEBHOOK_POLICIES)[number]
export const DEFAULT_WEBHOOK_POLICY: WebhookPolicy = "admins"

export const WEBHOOK_LIMITS = {
  personal: 3,
  team: 5,
  attemptsPerHour: 10,
  attemptsPerHostPerHour: 5,
  codeMs: 10 * 60_000,
  codeAttempts: 5,
  draftMs: 24 * 3_600_000,
  recentSignInMs: 10 * 60_000,
  timeoutMs: 10_000,
  sendsPerMinute: 30,
  installationSendsPerMinute: 300,
  queued: 1000,
  backlogMs: 24 * 3_600_000,
  failuresToPause: 10,
} as const

export type WebhookPausedReason =
  | "owner"
  | "url_changed"
  | "manager_lost"
  | "access_lost"
  | "gone"
  | "failures"
  | "backlog"

export type WebhookDeliveryStatus = "sent" | "pending" | "failed" | "cancelled"

export interface WebhookDeliveryView {
  id: string
  eventId: string
  type: string
  occurredAt: number
  attempts: number
  status: WebhookDeliveryStatus
  httpStatus: number | null
  durationMs: number | null
}

type WebhookStatus = "unverified" | "awaiting_code" | "verified" | "active" | "paused"

const Id = v.pipe(v.string(), v.minLength(1), v.maxLength(64))
const Host = v.pipe(v.string(), v.toLowerCase(), v.regex(/^[a-z0-9.-]{1,253}$/))

const WebhookOwnerSchema = v.variant("kind", [
  v.object({ kind: v.literal("user") }),
  v.object({ kind: v.literal("team"), id: Id }),
])
export type WebhookOwnerInput = v.InferOutput<typeof WebhookOwnerSchema>

const WebhookScopeSchema = v.variant("kind", [
  v.object({ kind: v.literal("drop"), id: Id }),
  v.object({ kind: v.literal("folder"), id: Id }),
  v.object({ kind: v.literal("all") }),
])
export type WebhookScope = v.InferOutput<typeof WebhookScopeSchema>

const Events = v.pipe(
  v.array(v.picklist(WEBHOOK_EVENTS)),
  v.minLength(1, "Pick at least one event."),
  v.transform((events) => WEBHOOK_EVENTS.filter((event) => events.includes(event))),
)
const Name = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80))
const Description = v.pipe(v.string(), v.trim(), v.maxLength(280))
const Url = v.pipe(v.string(), v.trim(), v.maxLength(2048), v.startsWith("https://", "Use an https:// URL."))

export const WebhookCreateSchema = v.object({
  owner: WebhookOwnerSchema,
  name: Name,
  description: v.optional(Description),
  url: Url,
  events: Events,
  scope: WebhookScopeSchema,
})
export type WebhookCreateInput = v.InferOutput<typeof WebhookCreateSchema>

export const WebhookEditSchema = v.object({
  name: v.optional(Name),
  description: v.optional(v.nullable(Description)),
  url: v.optional(Url),
  events: v.optional(Events),
  scope: v.optional(WebhookScopeSchema),
  confirm: v.optional(v.boolean()),
})
export type WebhookEditInput = v.InferOutput<typeof WebhookEditSchema>

export const WebhookCodeSchema = v.object({ code: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(32)) })

export const WebhookRotateSchema = v.object({ confirm: v.optional(v.boolean()) })

export const WebhookEstimateSchema = v.object({
  owner: WebhookOwnerSchema,
  events: Events,
  scope: WebhookScopeSchema,
})

export const WebhookPolicySchema = v.object({
  policy: v.picklist(WEBHOOK_POLICIES),
  delegates: v.optional(v.pipe(v.array(Id), v.maxLength(100)), []),
  hosts: v.optional(v.pipe(v.array(Host), v.maxLength(50)), []),
})
export type WebhookPolicyInput = v.InferOutput<typeof WebhookPolicySchema>

interface WebhookOwner {
  kind: "user" | "team"
  id: string
  name: string
}

export interface WebhookView {
  id: string
  owner: { kind: "user" | "team"; id: string }
  managerId: string
  name: string
  description: string | null
  host: string
  events: WebhookEvent[]
  scope: { kind: WebhookScope["kind"]; id: string | null; title: string | null }
  status: WebhookStatus
  verified: boolean
  pausedReason: WebhookPausedReason | null
  code: { expiresAt: number; attemptsLeft: number } | null
  rotating: boolean
  createdBy: string
  createdAt: number
  updatedAt: number
  activatedAt: number | null
}

export interface WebhookTeamPolicy {
  policy: WebhookPolicy
  delegates: string[]
  hosts: string[]
}

export interface WebhookGroup {
  owner: WebhookOwner
  hosts: string[]
  used: number
  limit: number
  canManage: boolean
  policy?: WebhookTeamPolicy
  webhooks: WebhookView[]
}

export interface WebhookList {
  enabled: boolean
  hosts: string[]
  groups: WebhookGroup[]
}

export interface WebhookEstimate {
  events: WebhookEvent[]
  scope: WebhookScope["kind"]
  documents: number
  futureDocuments: boolean
  activity: { count: number; partial: boolean; since: number } | null
}

export interface ActivityEvent {
  seq: number
  id: string
  type: WebhookEvent
  occurredAt: number
  dropId: string
  version?: number
  ownerId: string
  teamId: string | null
  folderIds: string[]
  messageId?: string
  threadId?: string
}

export const activityEventName = (type: WebhookEvent) => `drop.${type}` as const
export const activityTypeOf = (name: string): WebhookEvent | null =>
  WEBHOOK_EVENTS.find((type) => name === activityEventName(type)) ?? null

export interface WebhookPayload {
  schema: 1
  id: string
  type: WebhookEvent
  occurred_at: string
  drop_id: string
  version?: number
  thread_id?: string
  message_id?: string
}

export const webhookPayload = (event: ActivityEvent): WebhookPayload => ({
  schema: 1,
  id: event.id,
  type: event.type,
  occurred_at: new Date(event.occurredAt).toISOString(),
  drop_id: event.dropId,
  ...(event.version === undefined ? {} : { version: event.version }),
  ...(event.threadId && { thread_id: event.threadId, message_id: event.messageId }),
})

export function webhookPayloadExample(type: WebhookEvent) {
  return webhookPayload({
    seq: 1,
    id: "evt_7f2",
    type,
    occurredAt: Date.UTC(2026, 11, 12, 12),
    dropId: "doc_9a1",
    ownerId: "",
    teamId: null,
    folderIds: [],
    ...(type === "approval.granted" && { version: 4 }),
    ...(type === "comment.created" && { threadId: "thr_3c8", messageId: "msg_5d1" }),
  })
}

export interface WebhookTestPayload {
  schema: 1
  type: "webhook.verification"
  webhook_id: string
  code: string
  expires_at: string
}

export const parseWebhookHosts = (text: string) => [
  ...new Set(
    text
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  ),
]

export function webhookTarget(url: string, hosts: readonly string[]) {
  if (!URL.canParse(url)) return { problem: "url" } as const
  const parsed = new URL(url)
  if (parsed.protocol !== "https:") return { problem: "protocol" } as const
  if (parsed.username || parsed.password) return { problem: "credentials" } as const
  if (parsed.port) return { problem: "port" } as const
  if (!hosts.includes(parsed.hostname)) return { problem: "host" } as const
  return { host: parsed.hostname } as const
}

export function webhookHost(url: string, hosts: readonly string[]): string | null {
  return webhookTarget(url, hosts).host ?? null
}
