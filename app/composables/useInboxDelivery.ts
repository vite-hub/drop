import { useDelivery, type DeliveryEntry, type DeliveryResult } from "vite-hub/sync/vue"
import type { InboxSend } from "#shared/inbox"
import type { DecisionAnswer } from "~/utils/decision-answer"

type Operation =
  | { kind: "message"; body: InboxSend }
  | { kind: "read"; body: { ids: string[]; done?: boolean; snoozeUntil?: number | null } }
  | { kind: "decision"; dropId: string; v: number; revision?: number; question: string; answer: DecisionAnswer }

async function deliver({ id, account, input }: DeliveryEntry<Operation>): Promise<DeliveryResult> {
  const options = { headers: { "idempotency-key": id, "x-drop-account": account }, retry: 0, timeout: 25_000 }
  try {
    if (input.kind === "message") {
      await $fetch("/api/inbox", { ...options, method: "POST", body: input.body })
    } else if (input.kind === "read") {
      await $fetch("/api/inbox/read", { ...options, method: "PUT", body: input.body })
    } else {
      const { files = [], ...answer } = input.answer
      const data = { question: input.question, ...answer }
      let body: FormData | typeof data = data
      if (files.length) {
        body = new FormData()
        body.set("data", JSON.stringify(data))
        for (const file of files) body.append("image", file)
      }
      await $fetch(`/api/drops/${input.dropId}/decision`, {
        ...options,
        method: "PUT",
        query: { v: input.v, revision: input.revision },
        body,
      })
    }
    return { sent: true }
  } catch (error) {
    if (!(error instanceof Error && "response" in error && error.response instanceof Response)) throw error
    const { status, headers } = error.response
    if (status === 401) return { paused: true }
    if (status === 429 || status >= 500 || status === 408) {
      const after = headers.get("retry-after")
      if (after) {
        const ms = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
        if (ms > 0) return { retryAfter: ms }
      }
      throw error
    }
    return { failed: errorText(error, "Couldn't deliver this change.") }
  }
}

function createInboxDelivery() {
  const app = useNuxtApp()
  const { data: me } = useNuxtData<{ id: string } | null>(keys.me)
  const account = () => me.value?.id
  const sent = createEventHook<string>()
  const queue = useDelivery<Operation>({
    name: "drop-inbox-v1",
    account,
    send: deliver,
    onSent(id) {
      void sent.trigger(id)
    },
  })
  const known = new Map<string, Operation>()
  // Sent changes the lists have not loaded yet: the queue drops an entry before the refreshed list arrives.
  const settling = shallowRef<Operation[]>([])
  const folder = useRouter().currentRoute
  watch(
    queue.entries,
    (rows) => {
      for (const row of rows) known.set(row.id, row.input)
    },
    { flush: "sync" },
  )
  watch(
    account,
    () => {
      known.clear()
      settling.value = []
    },
    { flush: "sync" },
  )
  sent.on((id) => {
    const input = known.get(id)
    known.delete(id)
    const update: string[] = []
    if (input?.kind === "decision") {
      invalidatePrefetchedDrop({ id: input.dropId })
      update.push(keys.drop(input.dropId), keys.drop(input.dropId, input.v))
    } else if (input?.kind === "message" && input.body.conversationId) {
      const key = keys.conversation(input.body.conversationId)
      forgetPrefetched(key)
      update.push(key)
    }
    if (input?.kind !== "read" || input.body.done !== undefined || input.body.snoozeUntil !== undefined) {
      update.push(keys.inbox, keys.inboxDone)
      const folderId = folder.value.query.folder
      if (typeof folderId === "string") update.push(`${keys.inbox}:${folderId}`, `${keys.inboxDone}:${folderId}`)
    }
    if (!update.length) return
    if (input?.kind === "read") settling.value = [...settling.value, input]
    void app
      .runWithContext(() => refreshNuxtData(update))
      .finally(() => (settling.value = settling.value.filter((applied) => applied !== input)))
  })
  async function dismiss(id: string) {
    await queue.dismiss(id)
    known.delete(id)
  }
  return { ...queue, dismiss, account, settling, onSent: sent.on }
}

const senders = new WeakMap<object, ReturnType<typeof createInboxDelivery>>()
export function useInboxDelivery() {
  const app = useNuxtApp()
  const known = senders.get(app)
  if (known) return known
  const sender = effectScope(true).run(createInboxDelivery)
  if (!sender) throw new Error("Couldn't start delivery.")
  senders.set(app, sender)
  return sender
}
