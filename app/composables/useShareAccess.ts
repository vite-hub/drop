import { isPublic, LINK_LABELS, type Share } from "#shared/share"
import type { DropDetail } from "#shared/types"

export function useShareAccess(drop: () => DropDetail, shown: () => boolean = () => true) {
  const { setShare } = useDropActions()
  const { data: me } = useMe()
  const notify = useNotify()

  const own = computed<Share>(() => drop().ownShare ?? drop().share)
  const all = computed(() => shareItems(me.value, drop()))
  const choices = computed(() => all.value.filter((item) => !item.disabled || item.value === own.value))
  const withTeam = computed(() => choices.value.some(({ value }) => value === "team"))
  const items = computed(() =>
    choices.value.map((item) => ({
      ...item,
      label: (!withTeam.value && LINK_LABELS[item.value]) || item.label,
      hint: item.description,
    })),
  )
  const explainLink = computed(() => !withTeam.value && choices.value.some((item) => isPublic(item.value)))
  const noPublic = computed(() =>
    isPublic(own.value) ? undefined : all.value.find((item) => item.value === "public" && item.disabled)?.description,
  )

  const pending = useState<string[]>("share-pending", () => [])
  const saving = computed(() => pending.value.includes(drop().id))
  const failure = ref<string>()
  let active = true
  onBeforeUnmount(() => {
    active = false
  })

  async function pick(next?: Share) {
    if (!next || saving.value || next === own.value) return
    failure.value = undefined
    const { id } = drop()
    pending.value.push(id)
    try {
      await setShare(drop(), next, (error) => {
        if (active && shown() && drop().id === id) failure.value = notify.problem(error, "Couldn't change sharing")
        else notify.fail("Couldn't change sharing", error)
      })
    } finally {
      pending.value = pending.value.filter((key) => key !== id)
    }
  }

  return { own, items, withTeam, explainLink, noPublic, saving, failure, pick }
}
