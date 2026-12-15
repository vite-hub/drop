import { connectRealtimeRoom } from "vite-hub/realtime/client"
import { type LatestState, NO_LATEST, parseLatestDigest } from "#shared/latest-digest"

export function useLatestRoom(link: () => string, enabled: () => boolean): Readonly<Ref<LatestState>> {
  const state = shallowRef(NO_LATEST)
  watch(
    () => (enabled() ? link() : null),
    (id, _before, onCleanup) => {
      state.value = NO_LATEST
      if (!id) return
      const room = connectRealtimeRoom("latest", id)
      let synced = false
      room.onUpdate(() => {
        const status = room.saveStatus()
        if (!status) {
          synced = false
          return
        }
        const latest = parseLatestDigest(status.digest)
        const { version, draft } = latest
        const before = state.value
        const rev = version === before.version && draft ? before.rev : 0
        const resynced = !synced && version === before.version && draft && before.draft
        synced = true
        if (
          version !== before.version ||
          latest.updatedAt !== before.updatedAt ||
          draft !== before.draft ||
          rev !== before.rev ||
          resynced
        )
          state.value = { ...latest, rev, ...(resynced ? { resync: (before.resync ?? 0) + 1 } : {}) }
      })
      room.onNotice((body) => {
        if (!body || typeof body !== "object" || !("type" in body) || body.type !== "draft") return
        const rev = "rev" in body && typeof body.rev === "number" ? body.rev : 0
        if (rev > state.value.rev) state.value = { ...state.value, rev }
      })
      onCleanup(() => room.destroy())
    },
    { immediate: true },
  )
  return state
}
