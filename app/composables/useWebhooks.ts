import type {
  WebhookCreateInput,
  WebhookDeliveryView,
  WebhookEditInput,
  WebhookEstimate,
  WebhookList,
  WebhookPolicyInput,
  WebhookTeamPolicy,
  WebhookView,
} from "#shared/webhooks"

export type WebhookTest = {
  response: { status: number; ok: boolean; ms: number; error?: "host" | "redirect" | "timeout" | "network" }
  code: { expiresAt: number; attemptsLeft: number }
}
export type WebhookStart = { webhook: WebhookView; secret: string | null }

export const useWebhookList = () =>
  useAsyncData(keys.webhooks, () => $fetch<WebhookList>("/api/webhooks"), { server: false, default: () => null })

const path = (id: string, rest = "") => `/api/webhooks/${encodeURIComponent(id)}${rest}`
type EstimateInput = Pick<WebhookCreateInput, "owner" | "events" | "scope">
type WebhookPostBody = WebhookCreateInput | EstimateInput | { code: string } | { confirm: boolean }
const post = <T>(url: string, body?: WebhookPostBody) => $fetch<T>(url, { method: "POST", body })

export function useWebhooks() {
  return {
    create: (input: WebhookCreateInput) => post<WebhookView>("/api/webhooks", input),
    estimate: (input: EstimateInput) => post<WebhookEstimate>("/api/webhooks/estimate", input),
    edit: (id: string, input: WebhookEditInput) => $fetch<WebhookView>(path(id), { method: "PATCH", body: input }),
    remove: (id: string) => $fetch<{ ok: true }>(path(id), { method: "DELETE" }),
    test: (id: string) => post<WebhookTest>(path(id, "/test")),
    verify: (id: string, code: string) => post<WebhookView>(path(id, "/verify"), { code }),
    activate: (id: string) => post<WebhookStart>(path(id, "/activate")),
    pause: (id: string) => post<WebhookView>(path(id, "/pause")),
    resume: (id: string) => post<WebhookStart>(path(id, "/resume")),
    rotate: (id: string, confirm?: boolean) => post<WebhookStart>(path(id, "/rotate"), { confirm: Boolean(confirm) }),
    deliveries: (id: string) => $fetch<{ deliveries: WebhookDeliveryView[] }>(path(id, "/deliveries")),
    replay: (id: string, delivery: string) =>
      post<unknown>(path(id, `/deliveries/${encodeURIComponent(delivery)}/replay`)),
    setPolicy: (team: string, input: WebhookPolicyInput) =>
      $fetch<WebhookTeamPolicy>(`/api/webhooks/policies/${encodeURIComponent(team)}`, { method: "PUT", body: input }),
  }
}

export const useWebhookReauth = () => useState("webhook-reauth", () => false)

export function useWebhookFailure() {
  const notify = useNotify()
  const reauth = useWebhookReauth()
  return (title: string, error: unknown) => {
    if (webhookErrorCode(error) === "WEBHOOK_SIGN_IN_AGAIN") {
      reauth.value = true
      return
    }
    reportClientError("webhooks", error, { title })
    notify.alert(title, webhookErrorText(error, errorText(error)))
  }
}
