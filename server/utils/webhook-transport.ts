import { signWebhook } from "vite-hub/env"
import { WEBHOOK_LIMITS, webhookHost } from "#shared/webhooks"

interface WebhookPost {
  url: string
  secret: string
  body: string
  event: string
  delivery: string
}

export interface WebhookResponse {
  status: number | null
  ok: boolean
  ms: number
  error?: "host" | "redirect" | "timeout" | "network"
}

export async function postWebhook(
  post: WebhookPost,
  hosts: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<WebhookResponse> {
  if (!webhookHost(post.url, hosts)) return { status: null, ok: false, ms: 0, error: "host" }
  const headers = {
    ...(await signWebhook(post.body, { provider: "github", secret: post.secret })),
    "content-type": "application/json",
    "user-agent": "Drop-Webhooks/1",
    "x-vitehub-event": post.event,
    "x-vitehub-delivery": post.delivery,
  }
  const started = Date.now()
  try {
    const response = await fetcher(post.url, {
      method: "POST",
      body: post.body,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_LIMITS.timeoutMs),
    })
    await response.body?.cancel()
    const ms = Date.now() - started
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400))
      return { status: response.status || null, ok: false, ms, error: "redirect" }
    return { status: response.status, ok: response.ok, ms }
  } catch (error) {
    const timeout = error instanceof DOMException && error.name === "TimeoutError"
    return { status: null, ok: false, ms: Date.now() - started, error: timeout ? "timeout" : "network" }
  }
}
