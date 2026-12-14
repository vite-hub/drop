import { connectRealtimeNotices } from "@vite-hub/realtime/client/notices"

const useInboxRoom = createSharedComposable((user: () => string | undefined) => {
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
  let catchUp = false
  watch(
    () => visibility.value === "visible" && user(),
    (id, _, onCleanup) => {
      if (!id) return
      const room = connectRealtimeNotices("inbox", "items")
      room.onNotice(() => void refresh())
      room.onStatus((status) => {
        if (status === "connected" && catchUp) void refresh()
        catchUp = status !== "connected"
      })
      onCleanup(() => {
        catchUp = true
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
