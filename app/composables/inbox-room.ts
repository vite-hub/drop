import type { InboxPage } from "#shared/inbox"
import { connectRealtimeNotices } from "@vite-hub/realtime/client/notices"

const useInboxRoom = createSharedComposable((user: () => string | undefined) => {
  const delivery = useInboxDelivery()
  const pages = new Map<() => string, () => void>()
  const visibility = useDocumentVisibility()
  const refresh = useDebounceFn(
    () => {
      const active = new Map([...pages].map(([key, load]) => [key(), load]))
      for (const load of active.values()) load()
    },
    150,
    { maxWait: 1000 },
  )
  const { realtime } = useRuntimeConfig().public
  const poll = realtime ? undefined : useIntervalFn(() => void refresh(), 60_000, { immediate: false })
  const { data } = useNuxtData<InboxPage>(keys.inbox)
  const missedWake = useTimeoutFn(
    () => {
      if (visibility.value === "visible" && user()) void refresh()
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
  let catchUp = false
  watch(
    () => visibility.value === "visible" && user(),
    (id, _, onCleanup) => {
      if (!id) return
      if (poll) {
        if (catchUp) void refresh()
        catchUp = true
        poll.resume()
        onCleanup(() => {
          poll.pause()
          refresh.cancel()
        })
        return
      }
      const room = connectRealtimeNotices("inbox", "items")
      room.onNotice(() => void refresh())
      room.onStatus((status) => {
        if (status === "connected") {
          delivery.wake()
          void refresh()
        }
      })
      onCleanup(() => {
        room.destroy()
        refresh.cancel()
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
