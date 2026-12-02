import { dropPath } from "#shared/links"
import type { DropDetail, FolderReviewItem } from "#shared/types"

export function useFolderReview(
  drop: Ref<DropDetail>,
  options: {
    publicView: boolean
    available: () => boolean
  },
) {
  const review = computed(() => drop.value.folderReview)
  const items = computed(() => review.value?.items ?? [])
  const going = ref<number>()
  let moves = 0
  onScopeDispose(() => moves++)
  watch(
    () => drop.value.id,
    () => (going.value = undefined),
  )
  const at = computed(() => going.value ?? review.value?.at ?? -1)
  const shown = computed(() => at.value >= 0 && options.available())
  const listOpen = ref(false)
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
    void Promise.resolve(move === moves ? navigateTo(to(item)) : undefined).then(
      (failure) => failure && settle(),
      settle,
    )
    return true
  }
  const step = (by: -1 | 1) => at.value >= 0 && show(at.value + by)

  function press(key: string, marking: boolean) {
    if (!shown.value) return false
    if (key === "j" || key === "k") return step(key === "j" ? 1 : -1)
    if (marking) return false
    if (key === "[") listOpen.value = !listOpen.value
    else return false
    return true
  }

  return {
    review,
    items,
    at,
    shown,
    listOpen,
    to,
    show,
    step,
    press,
  }
}
