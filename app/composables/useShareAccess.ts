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
    withTeam.value
      ? choices.value
      : choices.value.map((item) => ({ ...item, label: LINK_LABELS[item.value] ?? item.label })),
  )
  const explainLink = computed(() => !withTeam.value && choices.value.some((item) => isPublic(item.value)))
  const noPublic = computed(() =>
    isPublic(own.value) ? undefined : all.value.find((item) => item.value === "public" && item.disabled)?.description,
  )

  const saving = ref(false)
  const failure = ref<string>()
  let active = true
  onBeforeUnmount(() => {
    active = false
  })

  async function pick(next?: Share) {
    if (!next || saving.value || next === own.value) return
    failure.value = undefined
    saving.value = true
    await setShare(drop(), next, (error) => {
      if (active && shown()) failure.value = notify.problem(error, "Couldn't change sharing")
      else notify.fail("Couldn't change sharing", error)
    })
    saving.value = false
  }

  return { own, items, withTeam, explainLink, noPublic, saving, failure, pick }
}
