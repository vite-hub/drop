import {
  WEBHOOK_EVENTS,
  WEBHOOK_TEMPLATES,
  webhookTarget,
  type WebhookDeliveryStatus,
  type WebhookDeliveryView,
  type WebhookEvent,
  type WebhookGroup,
  type WebhookPausedReason,
  type WebhookPolicy,
  type WebhookScope,
  type WebhookView,
} from "#shared/webhooks"

export const WEBHOOKS_PATH = "/developers"

export type WebhookTemplate = keyof typeof WEBHOOK_TEMPLATES | "custom"

export const WEBHOOK_TEMPLATE_CHOICES: { value: WebhookTemplate; label: string; description: string }[] = [
  { value: "review", label: "Review", description: "Approvals and shared decisions" },
  { value: "comments", label: "Comments", description: "New messages and replies" },
  { value: "activity", label: "All activity", description: "Every event below" },
  { value: "custom", label: "Pick events", description: "Choose them yourself" },
]

export function templateOf(events: readonly WebhookEvent[]): WebhookTemplate {
  const picked = WEBHOOK_EVENTS.filter((event) => events.includes(event))
  for (const { value } of WEBHOOK_TEMPLATE_CHOICES) {
    if (value === "custom") continue
    const list = WEBHOOK_TEMPLATES[value]
    if (list.length === picked.length && list.every((event) => picked.includes(event))) return value
  }
  return "custom"
}

type ScopeView = WebhookView["scope"]

export const sameScope = (a: ScopeView | WebhookScope, b: ScopeView | WebhookScope) =>
  a.kind === b.kind && (a.kind === "all" || ("id" in a && "id" in b && a.id === b.id))

export type Step = { label: string; hint: string }

export function liveWebhookCode(hook: WebhookView, now: number) {
  return !hook.verified && hook.code && hook.code.expiresAt > now ? hook.code : null
}

export function nextStep(hook: WebhookView, now = Date.now()): Step {
  if (hook.status === "active") return { label: "Sending", hint: `Sending activity to ${hook.host}.` }
  const code = liveWebhookCode(hook, now)
  if (code)
    return {
      label: "Enter code",
      hint: `Code expires at ${clock(code.expiresAt)} (${plural(code.attemptsLeft, "try", "tries")} left).`,
    }
  if (hook.status === "paused") {
    if (!hook.verified)
      return { label: "Send test", hint: `${pausedText(hook.pausedReason)} Test the new URL and enter its code.` }
    return { label: "Resume", hint: `${pausedText(hook.pausedReason)} Resuming sends new activity only.` }
  }
  if (hook.status === "verified") return { label: "Activate", hint: "Verified. Activate to start sending." }
  return { label: "Send test", hint: "Draft. Send a test to get a verification code." }
}

function pausedText(reason: WebhookPausedReason | null) {
  switch (reason) {
    case "owner":
      return "Paused."
    case "url_changed":
      return "Paused: URL changed."
    case "manager_lost":
      return "Paused: its manager lost access. Another manager must resume it."
    case "access_lost":
      return "Paused: host is no longer allowed."
    case "gone":
      return "Paused: server returned 410 Gone."
    case "backlog":
      return "Paused: deliveries fell behind. Check deliveries before resuming."
    case "failures":
      return "Paused after repeated delivery failures."
    default:
      return "Paused."
  }
}

export const STATUS_BADGE: Record<WebhookView["status"], { label: string; color: "neutral" | "success" | "warning" }> =
  {
    unverified: { label: "Draft", color: "neutral" },
    awaiting_code: { label: "Waiting for code", color: "warning" },
    verified: { label: "Verified", color: "neutral" },
    active: { label: "Active", color: "success" },
    paused: { label: "Paused", color: "warning" },
  }

export function scopeText(scope: ScopeView, owner: "user" | "team") {
  if (scope.kind === "all") return owner === "team" ? "All the team's docs" : "All your docs"
  const title = scope.title ?? (scope.kind === "folder" ? "A folder" : "A doc")
  return scope.kind === "folder" ? `${title} and everything in it` : title
}

export const sourceText = (scope: ScopeView, owner: "user" | "team") =>
  scope.kind === "all" ? scopeText(scope, owner).toLowerCase() : scopeText(scope, owner)

export function quotaText(group: Pick<WebhookGroup, "used" | "limit">) {
  const left = Math.max(0, group.limit - group.used)
  return left ? `${group.used} of ${group.limit} used` : `Limit reached (${group.limit}). Delete one to add another`
}

export const POLICY_INFO: Record<WebhookPolicy, { label: string; description: string }> = {
  disabled: { label: "Off", description: "No team webhooks." },
  admins: { label: "Owners and admins", description: "Only owners and admins." },
  delegates: { label: "Selected members", description: "Owners, admins, and selected members." },
  all: { label: "All members", description: "Any team member." },
}

export function cannotManage(group: WebhookGroup) {
  if (group.owner.kind === "user") return "Webhooks are off for your account."
  return "Ask a team owner or admin to allow webhooks."
}

export function urlProblem(url: string, hosts: readonly string[]): string | null {
  const text = url.trim()
  if (!text) return null
  const { problem } = webhookTarget(text, hosts)
  if (!problem) return null
  return {
    url: "Enter a full URL, starting with https://.",
    protocol: "Use an https:// URL.",
    credentials: "Leave the user name and password out of the URL.",
    port: "Use the default port.",
    host: `This Drop sends only to ${listText(hosts)}.`,
  }[problem]
}

const MESSAGES: Record<string, string> = {
  WEBHOOKS_OFF: "Webhooks are off on this Drop.",
  WEBHOOK_NOT_ALLOWED: "You can't manage these webhooks.",
  WEBHOOK_SIGN_IN_AGAIN: "Sign in again to change webhooks.",
  WEBHOOK_NOT_FOUND: "Webhook not found.",
  WEBHOOK_SCOPE_NOT_FOUND: "Doc or folder not found.",
  WEBHOOK_HOST_NOT_ALLOWED: "Host not allowed on this Drop.",
  WEBHOOK_LIMIT: "Webhook limit reached. Delete one to add another.",
  WEBHOOK_CHANGED: "Webhook changed elsewhere. Reload and try again.",
  WEBHOOK_CODE_WRONG: "Code doesn't match.",
  WEBHOOK_CODE_EXPIRED: "Code expired. Send a new test.",
  WEBHOOK_NOT_VERIFIED: "Verify with a test code first.",
  WEBHOOK_STATE: "Webhook state changed. Reload and try again.",
  WEBHOOK_NO_ROTATION: "No new secret to switch to.",
  WEBHOOK_DELEGATE: "Pick members of this team.",
}

export const webhookErrorCode = (error: unknown) => apiFailureDetails(error).code

export function webhookErrorText(error: unknown, fallback: string) {
  const { code, statusText } = apiFailureDetails(error)
  if (code === "WEBHOOK_BUSY") return "Too many attempts this hour. Wait a moment and try again."
  if (code === "WEBHOOK_CODE_WRONG" && statusText) return statusText
  return (code && MESSAGES[code]) ?? fallback
}

export function clock(at: number) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(at)
}

export function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

export function listText(items: readonly string[], type: "conjunction" | "disjunction" = "disjunction") {
  return new Intl.ListFormat("en", { type }).format(items)
}

export const DELIVERY_BADGE: Record<
  WebhookDeliveryStatus,
  { label: string; color: "neutral" | "success" | "error" | "warning" }
> = {
  sent: { label: "Sent", color: "success" },
  pending: { label: "Pending", color: "warning" },
  failed: { label: "Failed", color: "error" },
  cancelled: { label: "Cancelled", color: "neutral" },
}

export const canReplay = (delivery: WebhookDeliveryView, hook: WebhookView) =>
  hook.status === "active" && delivery.status !== "pending"
