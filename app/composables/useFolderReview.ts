import { dropPath } from "#shared/links"
import type { DropDetail, FolderReview, FolderReviewItem } from "#shared/types"

export function useFolderReview(
  drop: Ref<DropDetail>,
  options: {
    publicView: boolean
    available: () => boolean
    canApprove: () => boolean
    approvalNotices: Ref<number>
    openLatest?: () => void
  },
) {
  const notify = useNotify()
  const scope = getCurrentScope()
  const review = computed(() => drop.value.folderReview)
  const overrides = useState<Record<string, boolean>>("folder-approvals", () => ({}))
  const committed = shallowRef<{ id: string; snapshot: FolderReview; approved: boolean }>()
  const isCurrentReview = (id: string, snapshot: FolderReview) => drop.value.id === id && review.value === snapshot
  const items = computed(() =>
    (review.value?.items ?? []).map((item) => {
      const state = committed.value
      const live = state?.id === item.id && isCurrentReview(state.id, state.snapshot) ? state.approved : undefined
      return { ...item, approved: overrides.value[item.id] ?? live ?? item.approved }
    }),
  )
  const going = ref<number>()
  let moves = 0
  onScopeDispose(() => moves++)
  watch(
    () => drop.value.id,
    () => (going.value = undefined),
  )
  const at = computed(() => going.value ?? review.value?.at ?? -1)
  const current = computed(() =>
    going.value === undefined ? items.value.find((item) => item.id === drop.value.id) : undefined,
  )
  const shown = computed(() => at.value >= 0 && options.available())
  const canApprove = computed(() => going.value === undefined && options.canApprove())
  const approvable = computed(() => shown.value && canApprove.value && Boolean(current.value?.pr))
  const listOpen = ref(false)
  const saving = ref(false)
  let save: Promise<void> | undefined
  watch(options.approvalNotices, async (_, __, onCleanup) => {
    const snapshot = review.value
    if (!snapshot) return
    const { id } = drop.value
    const pending = save
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    const superseded = () => controller.signal.aborted || !isCurrentReview(id, snapshot) || save !== pending
    try {
      if (saving.value) await pending
      if (superseded()) return
      const { approved } = await $fetch<{ approved: boolean }>(`/api/drops/${id}/refresh`, {
        method: "POST",
        signal: controller.signal,
      })
      if (superseded()) return
      committed.value = { id, snapshot, approved }
      const { [id]: _mine, ...others } = overrides.value
      overrides.value = others
    } catch {
      return
    }
  })
  const to = (item: Pick<FolderReviewItem, "id" | "link" | "slug" | "linked">) =>
    `${options.publicView ? dropPath(item) : `/drops/${item.id}`}${item.linked && review.value ? `?in=${encodeURIComponent(review.value.folder.id)}` : ""}`

  onMounted(() => {
    if (!shown.value) return
    for (const item of [items.value[at.value + 1], items.value[at.value - 1]]) {
      if (!item) continue
      const folder = item.linked ? review.value?.folder.id : undefined
      if (options.publicView) void prefetch(keys.dropLink(item.link), () => $fetch(`/api/links/${item.link}`))
      void prefetch(prefetchedDropKey(keys.drop(item.id), folder), () =>
        $fetch<DropDetail>(`/api/drops/${item.id}`, { query: { prefetch: 1, in: folder } }),
      )
      void prefetch(keys.comments(item.id), () => $fetch(`/api/drops/${item.id}/comments`))
    }
  })

  function show(index: number) {
    const item = items.value[index]
    if (!item || index === at.value) return false
    going.value = index
    listOpen.value = false
    const move = ++moves
    const settle = () => {
      if (move === moves) going.value = undefined
    }
    void Promise.resolve(save)
      .then(() => (move === moves ? navigateTo(to(item)) : undefined))
      .then((failure) => failure && settle(), settle)
    return true
  }
  const step = (by: -1 | 1) => at.value >= 0 && show(at.value + by)

  function toggleApproval() {
    const item = current.value
    if (!item?.pr || saving.value) return
    return (save = saveApproval(item))
  }

  async function saveApproval(item: FolderReviewItem) {
    const next = !item.approved
    const version = drop.value.version
    const previous = overrides.value[item.id]
    overrides.value = { ...overrides.value, [item.id]: next }
    saving.value = true
    try {
      await $fetch(
        `/api/drops/${item.id}/approval`,
        next ? { method: "PUT", query: { v: version } } : { method: "DELETE" },
      )
    } catch (error) {
      const { [item.id]: _mine, ...others } = overrides.value
      overrides.value = previous === undefined ? others : { ...others, [item.id]: previous }
      const openLatest = options.openLatest
      if (next && openLatest && error instanceof Error && "status" in error && error.status === 409) {
        const stillHere = () => scope?.active !== false && drop.value.id === item.id && drop.value.version === version
        if (stillHere())
          notify.say("A newer revision is available. Review it before approving.", {
            icon: "i-mingcute-history-line",
            action: { label: "Open latest", onClick: () => stillHere() && openLatest() },
          })
        return
      }
      notify.fail(next ? "Couldn't approve it" : "Couldn't undo the approval", error)
    } finally {
      saving.value = false
    }
  }

  function press(key: string, marking: boolean) {
    if (!shown.value) return false
    if (key === "j" || key === "k") return step(key === "j" ? 1 : -1)
    if (marking) return false
    if (key === "[") listOpen.value = !listOpen.value
    else if (key === "a" && approvable.value) void toggleApproval()
    else return false
    return true
  }

  return {
    review,
    items,
    at,
    current,
    shown,
    canApprove,
    listOpen,
    to,
    show,
    step,
    toggleApproval,
    press,
  }
}
