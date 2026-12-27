import type { AgentDraftDetail, DropDetail } from "#shared/types"
import type { LatestState } from "#shared/latest-digest"

type Held = AgentDraftDetail & { id: string }

const FETCH_WAIT_MS = 250
const FETCH_MAX_WAIT_MS = 1000

export function useAgentDraft(
  drop: Ref<DropDetail>,
  options: { latest: () => LatestState; enabled: () => boolean; busy: () => boolean },
) {
  const fetched = shallowRef<Held | null>(null)
  const held = shallowRef<Held | null>(null)
  const left = ref("")
  const here = () => `${drop.value.id}@${drop.value.version}`
  const mounted = useMounted()
  const open = () => drop.value.kind === "markdown" && options.enabled() && left.value !== here()
  const watching = computed(() => {
    if (!mounted.value) return false
    const latest = options.latest()
    return open() && latest.draft && latest.version === drop.value.version
  })

  const newest = (id: string, base: number) =>
    fetched.value?.id === id && fetched.value.base === base ? fetched.value.rev : 0
  let generation = 0
  let deferred = false
  async function load() {
    deferred = watching.value && options.busy()
    if (!watching.value || deferred) return
    const current = ++generation
    const { id, version } = drop.value
    const draft = await $fetch<AgentDraftDetail>(`/api/drops/${id}/draft`).catch((error: unknown) => {
      if (error && typeof error === "object" && "status" in error && error.status === 404) return null
      reportClientError("agent-draft", error, { drop: id })
      return undefined
    })
    if (current !== generation || drop.value.id !== id || drop.value.version !== version || draft === undefined) return
    if (!draft) fetched.value = null
    else if (draft.base === version && draft.rev > newest(id, version)) fetched.value = { ...draft, id }
  }
  const fetchSoon = useDebounceFn(load, FETCH_WAIT_MS, { maxWait: FETCH_MAX_WAIT_MS })
  watch([watching, () => options.latest().rev, () => options.latest().resync], ([on]) => on && void fetchSoon())
  watch(
    () => mounted.value && !options.latest().draft && options.latest().version === drop.value.version,
    (ended) => ended && (fetched.value = null),
  )
  watch(
    () => drop.value.id,
    () => {
      generation++
      fetched.value = held.value = null
    },
  )

  watch([fetched, () => mounted.value && !options.busy()], ([draft, free]) => {
    if (!free) return
    held.value = draft
    if (deferred) void fetchSoon()
  })

  const shown = computed(() => {
    const draft = held.value
    return draft && draft.id === drop.value.id && draft.base === drop.value.version && open() ? draft : null
  })
  return {
    shown,
    leave() {
      left.value = here()
    },
  }
}
