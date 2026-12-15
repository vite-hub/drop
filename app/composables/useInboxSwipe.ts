import { promiseTimeout } from "@vueuse/core"
import type { InboxItem } from "#shared/inbox"

type Pair = { before?: InboxItem; after?: InboxItem }
export type InboxSwipe = ReturnType<typeof useInboxSwipe>

export function useInboxSwipe(
  pair: () => Pair,
  current: () => string | undefined,
  end: () => boolean,
  step: (by: number) => Promise<boolean>,
) {
  const track = useTemplateRef<HTMLElement>("inboxTrack")
  const held = shallowRef<Pair>()
  const previews = computed(() => held.value ?? pair())
  const busy = ref(false)
  const rendered = shallowRef<{ id: string; version?: number }>()
  let origin: string | undefined
  let offset = 0

  function place(x: number, ms: number) {
    const el = track.value
    if (!el) return
    offset = x
    el.style.transition = ms ? `transform ${ms}ms var(--ease-out)` : "none"
    el.style.transform = x ? `translate3d(${x}px,0,0)` : ""
  }

  function cancel() {
    if (busy.value) return
    place(0, 140)
    held.value = undefined
  }

  function drag(dx: number) {
    if (busy.value) return
    if (!held.value) {
      origin = current()
      held.value = pair()
    }
    const available = dx > 0 ? held.value.before : held.value.after || end()
    place(available ? dx : resisted(dx), 0)
  }

  async function finish(by: -1 | 1) {
    const el = track.value
    if (!el || busy.value || !held.value || origin !== current()) return cancel()
    const goal = by < 0 ? held.value.before : held.value.after
    const terminal = by > 0 && !goal && end()
    if (!goal && !terminal) return cancel()
    const width = el.clientWidth
    const ms = Math.round(180 * Math.max(0, 1 - Math.abs(offset) / width))
    busy.value = true
    let moved = false
    try {
      place(-by * width, ms)
      await promiseTimeout(ms)
      const now = pair()
      if (origin !== current() || goal?.id !== (by < 0 ? now.before : now.after)?.id) return
      rendered.value = undefined
      moved = await step(by)
      if (!moved || !goal) return
      await nextTick()
      const query = inboxQuery(goal)
      const destination = query.drop || query.conversation
      if (destination && current() === goal.id)
        await until(
          () =>
            current() !== goal.id ||
            (rendered.value?.id === destination && (!query.v || rendered.value.version === Number(query.v))),
        ).toBe(true, { timeout: 3000 })
    } finally {
      place(0, moved ? 0 : 140)
      held.value = undefined
      busy.value = false
    }
  }

  return {
    previews,
    busy,
    drag,
    cancel,
    finish,
    painted: (id: string, version?: number) => {
      rendered.value = { id, version }
    },
  }
}
