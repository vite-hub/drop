import type { CommentUser } from "vite-hub/comments/client"
import { connectRealtimeNotices } from "@vite-hub/realtime/client/notices"
import type { AgentConversation, AgentMessage, AgentMessageStatus } from "#shared/agent-thread"

const REFRESH = 5000
const IDLE_REFRESH = 30_000
const FOLLOW_MS = 3_600_000

export function useAgentConversation(drop: MaybeRefOrGetter<string>, shown: () => boolean, author: () => CommentUser) {
  const base = computed(() => `/api/drops/${toValue(drop)}/agent`)
  const conversation = shallowRef<AgentConversation>()
  const problem = ref<string>()
  let turn = 0
  let sends = 0
  let stale = false
  let loading = false
  let loadedAt = 0
  const ownSent = new Set<string>()
  const pendingSent = new Set<string>()

  async function refresh() {
    if (sends) {
      stale = true
      return
    }
    const own = ++turn
    loading = true
    try {
      const next = await $fetch<AgentConversation>(base.value)
      if (own !== turn) return
      conversation.value = next
      problem.value = undefined
      loadedAt = Date.now()
    } catch (error) {
      if (own === turn) problem.value = errorText(error, "Couldn’t load the conversation.")
    } finally {
      if (own === turn) loading = false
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
      [...Object.values(conversation.value?.statuses ?? {}), ...(conversation.value?.answers ?? [])].some(
        ({ status }) => !isFinalStatus(status),
      ),
  )
  const { realtime } = useRuntimeConfig().public
  const connected = ref(false)
  const noticed = useThrottleFn(refresh, 300, true)
  const interval = computed(() => (moving.value && !connected.value ? REFRESH : IDLE_REFRESH))
  const { pause, resume } = useIntervalFn(refresh, interval, { immediate: false })
  watch(base, () => {
    conversation.value = undefined
    problem.value = undefined
  })
  watch(
    [watching, () => toValue(drop)],
    ([on, id], _, onCleanup) => {
      // The server renders the panel but never polls or joins a room: the room's client reads `location`.
      if (!on || import.meta.server) return pause()
      resume()
      void refresh()
      if (!realtime) return
      const room = connectRealtimeNotices("conversation", id)
      let reconnecting = false
      room.onNotice((body) => {
        const sent =
          typeof body === "object" && body && "sent" in body && typeof body.sent === "string" ? body.sent : undefined
        if (sent) {
          if (ownSent.delete(sent)) return
          if (sends) {
            pendingSent.add(sent)
            return
          }
        }
        void noticed()
      })
      room.onStatus((status) => {
        if (status === "disconnected") reconnecting = true
        connected.value = status === "connected"
        if (connected.value && (reconnecting || (!loading && Date.now() - loadedAt > 500))) {
          reconnecting = false
          void noticed()
        }
      })
      onCleanup(() => {
        room.destroy()
        connected.value = false
      })
    },
    { immediate: true },
  )

  function patch(change: (now: AgentConversation) => Partial<AgentConversation>) {
    const now = conversation.value
    if (now) conversation.value = { ...now, ...change(now) }
  }

  async function post(path: string, body: Record<string, unknown> | FormData, row?: AgentMessage) {
    turn++
    sends++
    if (row) patch(({ thread }) => ({ thread: [...thread, row] }))
    try {
      const sent = await $fetch<{ message: AgentMessage; status: AgentMessageStatus }>(`${base.value}/${path}`, {
        method: "POST",
        body,
      })
      if (!pendingSent.delete(sent.message.id)) {
        ownSent.add(sent.message.id)
        if (ownSent.size > 32) ownSent.delete(ownSent.values().next().value!)
      }
      patch(({ thread, statuses }) => ({
        thread: [...thread.filter(({ id }) => id !== row?.id && id !== sent.message.id), sent.message],
        statuses: { ...statuses, [sent.message.id]: sent.status },
      }))
    } catch (error) {
      patch(({ thread }) => ({ thread: thread.filter(({ id }) => id !== row?.id) }))
      throw error
    } finally {
      sends--
      for (const file of row?.attachments ?? []) URL.revokeObjectURL(file.url)
      if (!sends && (stale || pendingSent.size)) {
        stale = false
        pendingSent.clear()
        void refresh()
      }
    }
    if (!conversation.value) await refresh()
  }

  function send(data: { body: string; comments: number[]; requestId: string }, files: File[]) {
    const { id, name = "", image = null } = author()
    return post("messages", withImages(data, files), {
      id: `pending:${data.requestId}`,
      body: data.body,
      authorId: id,
      authorName: name,
      authorImage: image,
      agent: null,
      mentions: [],
      createdAt: Date.now(),
      editedAt: null,
      mine: true,
      attachments: files.map((file, index) => ({
        id: `pending:${data.requestId}:${index}`,
        filename: file.name,
        contentType: file.type,
        size: file.size,
        url: URL.createObjectURL(file),
      })),
      ...(data.comments.length ? { comments: data.comments } : {}),
    })
  }

  const press = (id: string, requestId: string, version: number) => post(`actions/${id}`, { requestId, version })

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
    } catch (error) {
      await refresh()
      throw error
    }
    turn++
    patch(({ statuses }) => ({
      statuses: { ...statuses, [id]: { ...statuses[id]!, status: "cancelled", at: Date.now() } },
    }))
  }

  async function pick(session: string) {
    await $fetch(`${base.value}/session`, { method: "PUT", body: { session } })
    await refresh()
  }

  return { conversation, following, problem, refresh, send, press, start, cancel, pick }
}
