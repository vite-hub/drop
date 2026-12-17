import type { AgentConversation, AgentMessage, AgentMessageStatus } from "#shared/agent-thread"

const REFRESH = 5000

export function useAgentConversation(drop: string, shown: () => boolean) {
  const url = `/api/drops/${drop}/agent`
  const conversation = shallowRef<AgentConversation>()
  const problem = ref<string>()
  let turn = 0

  async function refresh() {
    const own = ++turn
    try {
      const next = await $fetch<AgentConversation>(url)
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
  const moving = computed(
    () =>
      starting.value || Object.values(conversation.value?.statuses ?? {}).some(({ status }) => !isFinalStatus(status)),
  )
  const { pause, resume } = useIntervalFn(refresh, REFRESH, { immediate: false })
  watch(watching, (on) => on && refresh(), { immediate: true })
  watch(
    () => watching.value && moving.value,
    (on) => (on ? resume() : pause()),
  )

  async function send(data: { body: string; comments: number[]; requestId: string }, files: File[]) {
    await $fetch<{ message: AgentMessage; status: AgentMessageStatus }>(`${url}/messages`, {
      method: "POST",
      body: withImages(data, files),
    })
    await refresh()
  }

  async function press(id: string, requestId: string) {
    await $fetch(`${url}/actions/${id}`, { method: "POST", body: { requestId } })
    await refresh()
  }

  async function start(project: string, requestId: string) {
    try {
      await $fetch(`${url}/start`, { method: "POST", body: { project, requestId } })
    } finally {
      await refresh()
    }
  }

  async function cancel(id: string) {
    try {
      await $fetch(`${url}/messages/${id}`, { method: "DELETE" })
    } finally {
      await refresh()
    }
  }

  async function pick(session: string) {
    await $fetch(`${url}/session`, { method: "PUT", body: { session } })
    await refresh()
  }

  return { conversation, problem, refresh, send, press, start, cancel, pick }
}
