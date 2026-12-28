export const WEBHOOK_EVENTS = ["comment.created", "approval.granted", "decision.changed"] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export const activityEventName = (type: WebhookEvent) => `drop.${type}` as const
export const activityTypeOf = (name: string): WebhookEvent | null =>
  WEBHOOK_EVENTS.find((type) => name === activityEventName(type)) ?? null

export const parseWebhookHosts = (text: string) => [
  ...new Set(
    text
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  ),
]
