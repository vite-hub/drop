import type { AdjacentQuery } from "vite-hub/sync/vue"
import type { InboxItem } from "#shared/inbox"
import type { DropDetail } from "#shared/types"

export const inboxNeighboursKey: InjectionKey<ComputedRef<DropDetail[]>> = Symbol("Inbox documents")

export function useInboxWindow(rows: Ref<InboxItem[]>, selected: Ref<string | undefined>, isPaused: () => boolean) {
  const { account, entries } = useInboxDelivery()
  const online = useOnline()
  const visible = useDocumentVisibility()
  const near = shallowReactive(new Map<string, DropDetail>())
  const excerpts = shallowReactive(new Map<string, string[]>())
  const active = computed(() => rows.value.findIndex((row) => row.id === selected.value))
  const adjacent = computed(() => [rows.value[active.value - 1], rows.value[active.value + 1]])
  const neighbours = computed(() =>
    adjacent.value.flatMap((row) => {
      if (!row) return []
      const { drop, v } = inboxQuery(row)
      if (!drop) return []
      const key = prefetchedDropKey(keys.drop(drop, Number(v) || undefined))
      // SAFETY: this is the same detail key used by readDropDetail below.
      const detail = near.get(row.id) ?? (preparedCopy(key) as DropDetail | undefined)
      return detail?.kind === "markdown" && !detail.contentOrigin ? [detail] : []
    }),
  )
  provide(inboxNeighboursKey, neighbours)

  function queries(item: InboxItem): AdjacentQuery[] {
    const { conversation, drop, v } = inboxQuery(item)
    const owner = account()
    const version = Number(v) || undefined
    const reads: AdjacentQuery[] = []
    function add<T>(
      key: string,
      fetch: (signal: AbortSignal) => Promise<T>,
      show?: (data: T, active: () => boolean) => unknown,
    ) {
      reads.push({
        key,
        async load(signal) {
          const current = prefetchedSession()
          if (!current() || !owner || account() !== owner || signal.aborted) return
          const data = await prepareInboxRead(key, () => fetch(signal))
          const valid = () => current() && !signal.aborted && account() === owner
          if (!data || !valid()) return
          // SAFETY: the foreground and speculative readers share a key and response type.
          await show?.(data as T, valid)
        },
      })
    }
    if (conversation) {
      add(
        keys.conversation(conversation),
        (signal) =>
          $fetch<{ items: InboxItem[] }>("/api/inbox/conversation", {
            query: { id: conversation },
            signal,
            priority: "low",
            onResponse({ response }) {
              if (!signal.aborted && account() === owner)
                rememberInbox(owner, keys.conversation(conversation), response, response._data)
            },
          }),
        (page) => excerpts.set(item.id, inboxPreviewBodies(page.items)),
      )
    } else if (drop) {
      add(
        prefetchedDropKey(keys.drop(drop, version)),
        (signal) => readDropDetail(drop, version, undefined, "low", signal),
        async (detail, valid) => {
          if (import.meta.server || detail.kind !== "markdown" || detail.contentOrigin) return
          const { inboxDropPreview } = await import("~/components/viewer/question-markdown")
          if (!valid()) return
          excerpts.set(item.id, [inboxDropPreview(item.drop?.title || item.subject, detail.content, detail.excerpt)])
          near.set(item.id, detail)
          if (near.size > 6) {
            for (const id of near.keys()) {
              if (!adjacent.value.some((row) => row?.id === id)) near.delete(id)
              if (near.size <= 6) break
            }
          }
        },
      )
      add(keys.comments(drop, version), (signal) => readDropComments(drop, version, "low", signal))
    }
    return reads
  }

  const concurrency = () => {
    if (
      !account() ||
      !online.value ||
      isPaused() ||
      visible.value !== "visible" ||
      entries.value.some(
        ({ input, error, paused }) =>
          !error &&
          !paused &&
          (input.kind !== "read" || input.body.done !== undefined || input.body.snoozeUntil !== undefined),
      )
    )
      return 0
    // SAFETY: Network Information is optional in browsers and absent from the DOM library.
    const network = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    return network?.saveData ? 0 : network?.effectiveType?.includes("2g") ? 1 : 2
  }
  const review = useAdjacentQueries({
    items: () => rows.value,
    current: () => selected.value,
    key: (row) => row.id,
    queries,
    limit: 48,
    concurrency,
  })
  watch(rows, (after, before) => {
    const changed = new Set<string>()
    const previous = new Map(before.map((row) => [row.id, row]))
    const conversations = new Map(before.filter((row) => row.conversationId).map((row) => [row.conversationId, row]))
    for (const row of after) {
      const was = previous.get(row.id) ?? (row.conversationId && conversations.get(row.conversationId))
      if (!was || (was.createdAt === row.createdAt && was.body === row.body && was.drop?.url === row.drop?.url))
        continue
      const { conversation, drop, v } = inboxQuery(row)
      if (conversation) changed.add(keys.conversation(conversation))
      if (drop) {
        changed.add(prefetchedDropKey(keys.drop(drop, Number(v) || undefined)))
        changed.add(keys.comments(drop, Number(v) || undefined))
      }
      near.delete(row.id)
      excerpts.delete(row.id)
    }
    const remaining = new Set(after.map((row) => row.id))
    for (const id of previous.keys()) {
      if (remaining.has(id)) continue
      near.delete(id)
      excerpts.delete(id)
    }
    for (const key of changed) forgetPrefetched(key)
    if (changed.size) review.refresh()
  })
  watch(account, () => {
    near.clear()
    excerpts.clear()
    review.refresh()
  })
  return { ...review, concurrency, excerpt: (row?: InboxItem) => row && excerpts.get(row.id) }
}
