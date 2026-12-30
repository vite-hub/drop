import { INBOX_MAX_IDS, type InboxItem, type InboxPage } from "#shared/inbox"

function wakeAt(page: InboxPage, previous = Infinity) {
  return page.nextWakeIn === undefined ? previous : Math.min(previous, Date.now() + page.nextWakeIn)
}

export function useInbox(view: "pending" | "done" = "pending", folder?: () => string | undefined) {
  const delivery = useInboxDelivery()
  const notify = useNotify()
  const { data: me } = useMe()
  const base = view === "done" ? keys.inboxDone : keys.inbox
  const key = () => (folder?.() ? `${base}:${folder()}` : base)
  const query = computed(() => ({ includeSent: "1", view, ...(folder?.() ? { folder: folder() } : {}) }))
  const copy = useInboxCopy(key, (saved) => (page.data.value = saved))
  const page = useApi<InboxPage>("/api/inbox", {
    key,
    query,
    ...copy.options,
    server: false,
    lazy: true,
    immediate: view === "pending" && Boolean(me.value),
    default: () => ({ items: [], following: [], followedFolders: [] }),
  })
  type Older = { items: InboxItem[]; pages: number; wake: number; next?: string } | null
  const olderPages = useState<Record<string, Older>>(`inbox-older:${me.value?.id}`, () => ({}))
  const older = computed({
    get: () => olderPages.value[key()] ?? null,
    set: (value: Older) => (olderPages.value = { ...olderPages.value, [key()]: value }),
  })
  const loadingMore = ref(false)

  const items = computed(() => {
    const seen = new Set(page.data.value.items.map((item) => item.id))
    const loaded = [...page.data.value.items]
    for (const item of older.value?.items ?? []) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      loaded.push(item)
    }
    const hidden = new Set<string>()
    const read = new Set<string>()
    const waiting = delivery.entries.value.flatMap(({ input, error }) => (error ? [] : [input]))
    for (const input of [...delivery.settling.value, ...waiting]) {
      if (input.kind !== "read") continue
      const { ids, done, snoozeUntil } = input.body
      for (const id of ids) {
        if (done !== undefined || snoozeUntil !== undefined) {
          if (done === (view === "pending") || snoozeUntil) hidden.add(id)
          else hidden.delete(id)
        } else read.add(id)
      }
    }
    const offline = copy.at.value !== undefined
    return loaded
      .filter(({ id }) => !hidden.has(id))
      .map((item) => (read.has(item.id) ? { ...item, read: true } : item))
      .map((item) => (offline && item.author.state ? { ...item, author: { ...item.author, state: undefined } } : item))
  })
  const following = computed(() => new Set(page.data.value.following))
  const followedFolders = computed(() => page.data.value.followedFolders)
  const next = computed(() => (older.value ? older.value.next : page.data.value.next))
  const unread = computed(() => inboxGroups(items.value).filter((group) => group.unread).length)

  let running: Promise<void> | undefined
  let again = false
  const readMeanwhile = new Set<string>()

  async function reload() {
    const requested = key()
    const owner = delivery.account()
    const firstPageBeforeRefresh = page.data.value
    readMeanwhile.clear()
    await page.refresh()
    if (requested !== key() || delivery.account() !== owner) return
    if (page.error.value) {
      page.data.value = firstPageBeforeRefresh
      if (readMeanwhile.size) setRead(readMeanwhile, true)
      return
    }
    const loaded = [...firstPageBeforeRefresh.items, ...(older.value?.items ?? [])]
    const count = new Set(loaded.map((item) => item.id)).size
    const previousPages = older.value?.pages ?? 0
    const seen = new Set(page.data.value.items.map((item) => item.id))
    const fetched: InboxItem[] = []
    let cursor = page.data.value.next
    let pages = 0
    let wake = Infinity
    const needsMore = () => pages < previousPages || seen.size < count
    const chain = Boolean(cursor) && needsMore()
    if (chain) loadingMore.value = true
    try {
      while (cursor && needsMore() && delivery.account() === owner && requested === key()) {
        const result = await loadPage(requested, cursor, owner)
        if (delivery.account() !== owner) return
        for (const item of result.items) {
          if (seen.has(item.id)) continue
          seen.add(item.id)
          fetched.push(item)
        }
        wake = wakeAt(result, wake)
        cursor = result.next
        pages++
      }
    } catch (error) {
      notify.fail("Couldn't load more", error)
    } finally {
      if (chain) loadingMore.value = false
    }
    if (delivery.account() !== owner) return
    const loadedPages = chain ? { items: fetched, pages, wake, next: cursor } : null
    olderPages.value = { ...olderPages.value, [requested]: loadedPages }
    if (readMeanwhile.size) setRead(readMeanwhile, true)
  }

  function refresh() {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      try {
        do {
          again = false
          await reload()
        } while (again)
      } finally {
        running = undefined
      }
    })()
    return running
  }

  if (import.meta.client) {
    const refreshLoaded = async () => {
      if (view === "pending" || page.status.value !== "idle") await refresh()
    }
    onMounted(() => {
      // The room already watches the first page of the main Inbox.
      const first = computed(() => (key() === keys.inbox ? Infinity : wakeAt(page.data.value)))
      const deadline = computed(() => Math.min(first.value, older.value?.wake ?? Infinity))
      watch(
        [deadline, copy.at],
        ([at, offline], _, cleanup) => {
          if (!Number.isFinite(at) || offline !== undefined) return
          const timer = setTimeout(refreshLoaded, Math.max(0, at - Date.now()))
          cleanup(() => clearTimeout(timer))
        },
        { immediate: true },
      )
      useLiveInbox(() => me.value?.id, key, refreshLoaded)
      useEventListener(window, "online", refreshLoaded)
    })
    delivery.lists.set(key, refreshLoaded)
    onScopeDispose(() => delivery.lists.delete(key))
  }

  function loadPage(requested: string, cursor: string, owner: ReturnType<typeof delivery.account>) {
    const savedKey = JSON.stringify([requested, cursor])
    return $fetch<InboxPage>("/api/inbox", {
      query: { ...query.value, cursor },
      timeout: 25_000,
      onResponse({ response }) {
        if (delivery.account() === owner) rememberInbox(owner, savedKey, response, response._data)
      },
    }).catch(async (error) => {
      const saved = await savedInbox(owner, savedKey, error)
      if (!saved || delivery.account() !== owner) throw error
      // SAFETY: this cursor key contains only an InboxPage projection.
      return saved.value as InboxPage
    })
  }

  async function more() {
    if (!next.value || loadingMore.value) return
    loadingMore.value = true
    const requested = key()
    const owner = delivery.account()
    const cursor = next.value
    try {
      const result = await loadPage(requested, cursor, owner)
      if (delivery.account() !== owner || requested !== key() || next.value !== cursor) return false
      olderPages.value[requested] = {
        items: [...(olderPages.value[requested]?.items ?? []), ...result.items],
        pages: (olderPages.value[requested]?.pages ?? 0) + 1,
        wake: wakeAt(result, olderPages.value[requested]?.wake),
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
    for (const id of ids) {
      if (read) readMeanwhile.add(id)
      else readMeanwhile.delete(id)
    }
    const mark = (item: InboxItem) => (ids.has(item.id) ? { ...item, read } : item)
    page.data.value = { ...page.data.value, items: page.data.value.items.map(mark) }
    if (older.value) older.value = { ...older.value, items: older.value.items.map(mark) }
  }

  const setDone = (item: InboxItem) => changeDone(inboxThread(items.value, item), { done: view !== "done" })

  async function changeDone(thread: InboxItem[], action: { done: boolean } | { snoozeUntil: number | null }) {
    const ids = thread.filter((entry) => !entry.recipientName).map((entry) => entry.id)
    try {
      while (ids.length) {
        await delivery.enqueue(`state:${thread[0]?.conversationId ?? thread[0]?.threadId ?? thread[0]?.id}`, {
          kind: "read",
          body: { ids: ids.splice(0, INBOX_MAX_IDS), ...action },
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
        await delivery.enqueue(`read:${batch[0]}`, { kind: "read", body: { ids: batch } })
      } catch (error) {
        setRead(pending, false)
        notify.fail("Couldn't mark as read", error)
        return
      }
    }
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

  return {
    items,
    following,
    followedFolders,
    next,
    unread,
    offlineAt: copy.at,
    status: page.status,
    error: page.error,
    loadingMore,
    refresh,
    more,
    markRead,
    setDone,
    changeDone,
    follow,
  }
}
