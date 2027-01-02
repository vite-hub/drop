import type { DropDetail } from "#shared/types"
import type { DropLink } from "#shared/links"
import type { EffectScope } from "vue"
import { type LatestState, NO_LATEST } from "#shared/latest-digest"

export function useLatestVersion(
  drop: Ref<DropDetail>,
  options: {
    enabled: MaybeRefOrGetter<boolean>
    busy: () => boolean
    lasting?: () => boolean
    onSeeChanges?: (version: number) => void
  },
) {
  const notify = useNotify()
  const config = useRuntimeConfig()
  const enabled = () => config.public.realtime && toValue(options.enabled)
  const room = shallowRef<Readonly<Ref<LatestState>>>()
  let scope: EffectScope | undefined
  let generation = 0
  const mounted = useMounted()
  watch(
    () => mounted.value && enabled(),
    async (on) => {
      const current = ++generation
      if (!on) {
        scope?.stop()
        scope = undefined
        room.value = undefined
        return
      }
      if (room.value || scope) return
      const nextScope = effectScope()
      scope = nextScope
      const { useLatestRoom } = await import("./latest-room")
      if (current !== generation || !enabled()) {
        nextScope.stop()
        if (scope === nextScope) scope = undefined
        return
      }
      room.value = nextScope.run(() => useLatestRoom(() => drop.value.link, enabled))
    },
  )
  onScopeDispose(() => {
    generation++
    scope?.stop()
  })
  const state = computed(() => room.value?.value ?? NO_LATEST)
  const latest = computed(() => state.value.version)

  const follow = () =>
    refreshNuxtData([keys.dropLink(drop.value.link), keys.drop(drop.value.id), keys.comments(drop.value.id)])

  const busy = computed(options.busy)
  const retryDelay = shallowRef(250)
  const retry = useTimeoutFn((resolve: () => void) => resolve(), retryDelay, { immediate: false })
  let told = ""
  const say = (version: number, onClick: () => void) => {
    const key = `${drop.value.id}@${version}`
    if (told === key) return
    told = key
    notify.say(`v${version} published`, {
      icon: "i-mingcute-history-line",
      action: { label: "See changes", onClick },
    })
  }
  const waits = () => mounted.value && busy.value
  watch([() => state.value.updatedAt, waits, () => drop.value.version], ([updatedAt, waiting]) => {
    if (!waiting && updatedAt && latest.value === drop.value.version && updatedAt > drop.value.updatedAt) void follow()
  })
  watch([latest, waits, () => drop.value.id], ([announced, waiting, id], _before, onCleanup) => {
    if (announced <= drop.value.version) return
    const controller = new AbortController()
    const { signal } = controller
    retryDelay.value = 250
    onCleanup(() => {
      controller.abort()
      retry.stop()
    })
    const current = () => !signal.aborted && enabled() && announced > drop.value.version
    const resolveNotice = async () => {
      if (!current()) return
      const target = await $fetch<DropLink>(`/api/links/${drop.value.link}`, { signal }).catch(() => null)
      if (!current()) return
      if (target && target.latest < announced) {
        retry.start(() => {
          retryDelay.value = Math.min(retryDelay.value * 2, 5000)
          void resolveNotice()
        })
        return
      }

      const version = target?.latest ?? announced
      const notice = target && (!target.latestMine || (waiting && options.lasting?.()))
      const showChanges = () => {
        if (drop.value.id === id) options.onSeeChanges?.(version)
      }
      if (waiting) {
        if (notice) say(version, () => void follow().then(showChanges))
        return
      }
      await follow()
      if (notice && !signal.aborted && drop.value.version === version) say(version, showChanges)
    }
    return resolveNotice()
  })
  return state
}
