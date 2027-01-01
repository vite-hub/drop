import type { DeliveryEntry, DeliveryResult } from "vite-hub/sync/vue"
import type { InboxSend } from "#shared/inbox"
import type { DecisionAnswer } from "~/utils/decision-answer"

type Operation =
  | { kind: "message"; body: InboxSend }
  | { kind: "read"; body: { ids: string[]; done?: boolean; snoozeUntil?: number | null } }
  | {
      kind: "decision"
      dropId: string
      v: number
      revision?: number
      seen?: string
      question: string
      answer: DecisionAnswer | null
    }

async function deliver({ id, account, input }: DeliveryEntry<Operation>): Promise<DeliveryResult> {
  const options = { headers: { "idempotency-key": id, "x-drop-account": account }, retry: 0, timeout: 25_000 }
  try {
    if (input.kind === "message") {
      await $fetch("/api/inbox", { ...options, method: "POST", body: input.body })
    } else if (input.kind === "read") {
      await $fetch("/api/inbox/read", { ...options, method: "PUT", body: input.body })
    } else if (!input.answer) {
      await $fetch(`/api/drops/${input.dropId}/decision`, {
        ...options,
        method: "DELETE",
        query: { v: input.v, revision: input.revision, question: input.question },
      })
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
        query: { v: input.v, revision: input.revision, seen: input.seen },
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
  const heldDecision = createEventHook<Extract<Operation, { kind: "decision" }>>()
  const sent = createEventHook<string>()
  const dismissed = createEventHook<string>()
  const queue = useDelivery<Operation>({
    name: "drop-inbox-v1",
    account,
    async send(entry) {
      const result = await deliver(entry)
      const { input } = entry
      if (
        "sent" in result &&
        input.kind === "read" &&
        (input.body.done !== undefined || input.body.snoozeUntil !== undefined)
      ) {
        held.set(entry.id, input)
        settling.value = [...settling.value, input]
      }
      return result
    },
    onSent(id) {
      void sent.trigger(id)
    },
  })
  const known = new Map<string, Operation>()
  const settling = shallowRef<Operation[]>([])
  const held = new Map<string, Operation>()
  const release = (input?: Operation) => {
    if (input) settling.value = settling.value.filter((applied) => applied !== input)
  }
  const deferLatest = dropRefreshGuards(app)
  const lists = new Map<() => string, () => Promise<void>>()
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
      held.clear()
      settling.value = []
    },
    { flush: "sync" },
  )
  sent.on((id) => {
    const input = known.get(id)
    known.delete(id)
    let hold = held.get(id)
    held.delete(id)
    const update: string[] = []
    const loads = new Map<string, () => Promise<void>>()
    if (input?.kind === "decision") {
      invalidatePrefetchedDrop({ id: input.dropId })
      if (deferDropRefresh(app, input.dropId)) void heldDecision.trigger(input)
      else update.push(keys.drop(input.dropId))
      update.push(keys.drop(input.dropId, input.v))
    } else if (input?.kind === "message" && input.body.conversationId) {
      const key = keys.conversation(input.body.conversationId)
      forgetPrefetched(key)
      update.push(key)
    }
    if (input?.kind !== "read" || input.body.done !== undefined || input.body.snoozeUntil !== undefined) {
      for (const [key, load] of lists) loads.set(key(), load)
    }
    if (!update.length && !loads.size) return release(hold)
    if (!hold && input?.kind === "read") {
      hold = input
      settling.value = [...settling.value, input]
    }
    void app
      .runWithContext(() => Promise.all([refreshNuxtData(update), ...[...loads.values()].map((load) => load())]))
      .finally(() => release(hold))
  })
  async function dismiss(id: string) {
    await queue.dismiss(id)
    void dismissed.trigger(id)
    known.delete(id)
    release(held.get(id))
    held.delete(id)
  }
  return {
    ...queue,
    dismiss,
    account,
    settling,
    lists,
    deferLatest,
    onHeldDecision: heldDecision.on,
    onSent: sent.on,
    onDismissed: dismissed.on,
  }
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
