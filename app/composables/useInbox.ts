import { INBOX_MAX_IDS, type InboxItem, type InboxPage, type InboxSend } from "#shared/inbox"

export function useInbox(view: "pending" | "done" = "pending", folder?: () => string | undefined) {
  const notify = useNotify()
  const { data: me } = useMe()
  const base = view === "done" ? keys.inboxDone : keys.inbox
  const key = () => (folder?.() ? `${base}:${folder()}` : base)
  const query = computed(() => ({ includeSent: "1", view, ...(folder?.() ? { folder: folder() } : {}) }))
  const page = useApi<InboxPage>("/api/inbox", {
    key,
    query,
    server: false,
    lazy: true,
    immediate: view === "pending" && Boolean(me.value),
    default: () => ({ items: [], following: [], followedFolders: [] }),
  })
  type Older = { items: InboxItem[]; next?: string } | null
  const olderPages = useState<Record<string, Older>>(`inbox-older:${me.value?.id}`, () => ({}))
  const older = computed({
    get: () => olderPages.value[key()] ?? null,
    set: (value: Older) => (olderPages.value = { ...olderPages.value, [key()]: value }),
  })
  const loadingMore = ref(false)

  const items = computed(() => {
    const seen = new Set(page.data.value.items.map((item) => item.id))
    return [...page.data.value.items, ...(older.value?.items ?? []).filter((item) => !seen.has(item.id))]
  })
  const following = computed(() => new Set(page.data.value.following))
  const followedFolders = computed(() => page.data.value.followedFolders)
  const next = computed(() => (older.value ? older.value.next : page.data.value.next))
  const unread = computed(() => inboxGroups(items.value).filter((group) => group.unread).length)

  async function refresh() {
    const requested = key()
    const count = items.value.length
    await page.refresh()
    if (page.error.value || requested !== key()) return
    older.value = null
    while (requested === key() && next.value && items.value.length < count && !loadingMore.value) {
      if (!(await more())) break
    }
  }

  if (import.meta.client && useRuntimeConfig().public.realtime) {
    const refreshLoaded = () => {
      if (view === "pending" || page.status.value !== "idle") void refresh()
    }
    onMounted(() => useLiveInbox(() => me.value?.id, key, refreshLoaded))
  }

  async function more() {
    if (!next.value || loadingMore.value) return
    loadingMore.value = true
    const requested = key()
    try {
      const result = await $fetch<InboxPage>("/api/inbox", { query: { ...query.value, cursor: next.value } })
      olderPages.value[requested] = {
        items: [...(olderPages.value[requested]?.items ?? []), ...result.items],
        next: result.next,
      }
      return true
    } catch (error) {
      notify.fail("Couldn't load more", error)
    } finally {
      loadingMore.value = false
    }
  }

  function setRead(ids: Set<string>, read: boolean) {
    const mark = (item: InboxItem) => (ids.has(item.id) ? { ...item, read } : item)
    page.data.value = { ...page.data.value, items: page.data.value.items.map(mark) }
    if (older.value) older.value = { ...older.value, items: older.value.items.map(mark) }
  }

  const setDone = (item: InboxItem) => changeDone(inboxThread(items.value, item), { done: view !== "done" })

  async function changeDone(
    thread: InboxItem[],
    action: { done: boolean } | { snoozeUntil: number | null },
    { keepalive = false }: { keepalive?: boolean } = {},
  ) {
    const ids = thread.filter((entry) => !entry.recipientName).map((entry) => entry.id)
    try {
      while (ids.length) {
        await $fetch("/api/inbox/read", {
          method: "PUT",
          body: { ids: ids.splice(0, INBOX_MAX_IDS), ...action },
          keepalive,
        })
      }
    } catch (error) {
      void refresh()
      notify.fail(
        "snoozeUntil" in action
          ? action.snoozeUntil === null
            ? "Couldn't undo snooze"
            : "Couldn't snooze"
          : action.done
            ? "Couldn't mark as done"
            : "Couldn't move back to Inbox",
        error,
      )
      return false
    }
    await refresh()
    if (view !== "pending" || folder?.()) void refreshNuxtData(keys.inbox)
    return true
  }

  async function markRead(selected: InboxItem[]) {
    const unreadIds = selected.filter((item) => !item.read).map((item) => item.id)
    if (!unreadIds.length) return
    while (unreadIds.length) {
      const batch = unreadIds.splice(0, INBOX_MAX_IDS)
      const pending = new Set(batch)
      setRead(pending, true)
      try {
        await $fetch("/api/inbox/read", { method: "PUT", body: { ids: batch } })
      } catch (error) {
        setRead(pending, false)
        notify.fail("Couldn't mark as read", error)
        return
      }
    }
    if (selected.some((item) => item.kind === "comment" || item.kind === "share")) await refresh()
  }

  async function follow(dropId: string, on: boolean) {
    const before = page.data.value
    const rest = before.following.filter((id) => id !== dropId)
    page.data.value = { ...before, following: on ? [...rest, dropId] : rest }
    try {
      await $fetch("/api/inbox/follow", { method: "PUT", body: { dropId, follow: on } })
      await refresh()
    } catch (error) {
      page.data.value = { ...page.data.value, following: before.following }
      notify.fail(on ? "Couldn't follow comments" : "Couldn't stop following comments", error)
    }
  }

  async function send(input: InboxSend) {
    const sent = await $fetch<{ id: string; conversationId?: string }>("/api/inbox", { method: "POST", body: input })
    await refresh()
    return sent
  }

  return {
    items,
    following,
    followedFolders,
    next,
    unread,
    status: page.status,
    error: page.error,
    loadingMore,
    refresh,
    more,
    markRead,
    setDone,
    changeDone,
    follow,
    send,
  }
}
