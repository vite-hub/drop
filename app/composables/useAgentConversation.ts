import type { AgentConversation, AgentMessage, AgentMessageStatus } from "#shared/agent-thread"

const REFRESH = 5000
const IDLE_REFRESH = 30_000
const FOLLOW_MS = 3_600_000

export function useAgentConversation(drop: MaybeRefOrGetter<string>, shown: () => boolean) {
  const base = computed(() => `/api/drops/${toValue(drop)}/agent`)
  const conversation = shallowRef<AgentConversation>()
  const problem = ref<string>()
  let turn = 0

  async function refresh() {
    const own = ++turn
    try {
      const next = await $fetch<AgentConversation>(base.value)
      if (own !== turn) return
      conversation.value = next
      problem.value = undefined
    } catch (error) {
      if (own === turn) problem.value = errorText(error, "Couldn’t load the conversation.")
    }
  }

  const visibility = useDocumentVisibility()
  const watching = computed(() => shown() && visibility.value === "visible")
  const starting = computed(() => {
    const last = conversation.value?.start.last
    return Boolean(last && isPendingStart(last.status))
  })
  const following = computed(() => {
    const { last } = conversation.value?.start ?? {}
    if (!last?.session || Date.now() - last.at > FOLLOW_MS) return null
    if (!(isPendingStart(last.status) || ["delivered", "failed"].includes(last.status))) return null
    return conversation.value!.thread.some(({ agent, createdAt }) => agent && createdAt > last.at) ? null : last.session
  })
  const moving = computed(
    () =>
      starting.value ||
      Boolean(following.value) ||
      Object.values(conversation.value?.statuses ?? {}).some(({ status }) => !isFinalStatus(status)),
  )
  const interval = computed(() => (moving.value ? REFRESH : IDLE_REFRESH))
  const { pause, resume } = useIntervalFn(refresh, interval, { immediate: false })
  watch(base, () => {
    conversation.value = undefined
    problem.value = undefined
  })
  watch(
    [watching, base],
    ([on]) => {
      if (!on) return pause()
      resume()
      void refresh()
    },
    { immediate: true },
  )

  async function send(data: { body: string; comments: number[]; requestId: string }, files: File[]) {
    await $fetch<{ message: AgentMessage; status: AgentMessageStatus }>(`${base.value}/messages`, {
      method: "POST",
      body: withImages(data, files),
    })
    await refresh()
  }

  async function press(id: string, requestId: string, version: number) {
    await $fetch(`${base.value}/actions/${id}`, { method: "POST", body: { requestId, version } })
    await refresh()
  }

  async function start(project: string, requestId: string) {
    try {
      await $fetch(`${base.value}/start`, { method: "POST", body: { project, requestId } })
    } finally {
      await refresh()
    }
  }

  async function cancel(id: string) {
    try {
      await $fetch(`${base.value}/messages/${id}`, { method: "DELETE" })
    } finally {
      await refresh()
    }
  }

  async function pick(session: string) {
    await $fetch(`${base.value}/session`, { method: "PUT", body: { session } })
    await refresh()
  }

  return { conversation, following, problem, refresh, send, press, start, cancel, pick }
}
