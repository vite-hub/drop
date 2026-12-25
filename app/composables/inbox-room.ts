import type { InboxPage } from "#shared/inbox"
import { connectRealtimeNotices } from "@vite-hub/realtime/client/notices"

const HIDDEN_GRACE = 60_000

const useInboxRoom = createSharedComposable((user: () => string | undefined) => {
  const delivery = useInboxDelivery()
  const pages = new Map<() => string, () => void>()
  const visibility = useDocumentVisibility()
  let stale = false
  const refresh = useDebounceFn(
    () => {
      stale = false
      const active = new Map([...pages].map(([key, load]) => [key(), load]))
      for (const load of active.values()) load()
    },
    150,
    { maxWait: 1000 },
  )
  const changed = () => {
    stale = true
    if (visibility.value === "visible") void refresh()
  }
  const { realtime } = useRuntimeConfig().public
  const poll = realtime ? undefined : useIntervalFn(() => void refresh(), 60_000, { immediate: false })
  const { data } = useNuxtData<InboxPage>(keys.inbox)
  const missedWake = useTimeoutFn(
    () => {
      if (user()) changed()
    },
    () => (data.value?.nextWakeIn ?? 0) + (realtime ? 15_000 : 0),
    { immediate: false },
  )
  watch(
    data,
    (page, previous) => {
      if (page?.nextWakeIn === undefined) missedWake.stop()
      else if (!missedWake.isPending.value || page.nextWakeIn !== previous?.nextWakeIn) missedWake.start()
    },
    { immediate: true },
  )
  if (poll) {
    let catchUp = false
    watch(
      () => visibility.value === "visible" && user(),
      (id, _, onCleanup) => {
        if (!id) return
        if (catchUp) void refresh()
        catchUp = true
        poll.resume()
        onCleanup(() => {
          poll.pause()
          refresh.cancel()
        })
      },
      { immediate: true },
    )
    return pages
  }
  let room: { destroy(): void } | undefined
  let hiddenAt = 0
  const close = () => {
    room?.destroy()
    room = undefined
  }
  const leave = useTimeoutFn(close, HIDDEN_GRACE, { immediate: false })
  onScopeDispose(close)
  watch(
    () => [user(), visibility.value === "visible"] as const,
    ([id, visible], previous) => {
      refresh.cancel()
      if (id !== previous?.[0]) close()
      if (!id) return
      if (!visible) {
        hiddenAt = Date.now()
        leave.start()
        return
      }
      leave.stop()
      if (Date.now() - hiddenAt >= HIDDEN_GRACE) close()
      if (room) {
        delivery.wake()
        if (stale) void refresh()
        return
      }
      const next = connectRealtimeNotices("inbox", "items")
      room = next
      next.onNotice(changed)
      next.onStatus((status) => {
        if (status !== "connected") return
        delivery.wake()
        changed()
      })
    },
    { immediate: true },
  )
  return pages
})

export function useLiveInbox(user: () => string | undefined, key: () => string, refresh: () => void) {
  const pages = useInboxRoom(user)
  pages.set(key, refresh)
  onScopeDispose(() => pages.delete(key))
}
