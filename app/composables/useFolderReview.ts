import { dropPath } from "#shared/links"
import type { DropDetail, FolderReviewItem } from "#shared/types"

export function useFolderReview(
  drop: Ref<DropDetail>,
  options: { publicView: boolean; available: () => boolean; canApprove: () => boolean },
) {
  const notify = useNotify()
  const review = computed(() => drop.value.folderReview)
  const overrides = useState<Record<string, boolean>>("folder-approvals", () => ({}))
  const items = computed(() =>
    (review.value?.items ?? []).map((item) => ({ ...item, approved: overrides.value[item.id] ?? item.approved })),
  )
  const going = ref<number>()
  let moves = 0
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
  const saved = createEventHook<void>()
  const to = (item: Pick<FolderReviewItem, "id" | "link" | "slug" | "linked">) =>
    `${options.publicView ? dropPath(item) : `/drops/${item.id}`}${item.linked && review.value ? `?in=${review.value.folder.id}` : ""}`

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
      .then(() => navigateTo(to(item)))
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
    overrides.value = { ...overrides.value, [item.id]: next }
    saving.value = true
    try {
      await $fetch(`/api/drops/${item.id}/approval`, { method: next ? "PUT" : "DELETE" })
      void saved.trigger()
    } catch (error) {
      overrides.value = { ...overrides.value, [item.id]: !next }
      notify.fail(next ? "Couldn't approve it" : "Couldn't undo the approval", error)
    } finally {
      saving.value = false
    }
  }

  function forget() {
    const { [drop.value.id]: _mine, ...others } = overrides.value
    overrides.value = others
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
    forget,
    onSaved: saved.on,
  }
}
