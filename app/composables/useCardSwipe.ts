import type { FrameMessage } from "#shared/frame-messages"
import type { InboxSwipe } from "./useInboxSwipe"
import type { FrameBox } from "./useDropFrame"

type Step = -1 | 1

const SETTLE = 200
const ENTER = 220
const STRANDED = 3000
const SIDEWAYS =
  "input, textarea, select, [contenteditable]:not([contenteditable='false']), canvas, video, audio, iframe, [draggable='true'], [role='slider'], :popover-open, dialog[open]"

let arriving: { by: Step; at: number } | undefined

function takesSideways(target: EventTarget | null, card: HTMLElement) {
  for (let el = target instanceof Element ? target : null; el && el !== card; el = el.parentElement) {
    if (el.matches(SIDEWAYS)) return true
    const style = getComputedStyle(el)
    if (!/auto|manipulation|pan-x/.test(style.touchAction)) return true
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX)) return true
  }
  return false
}

export function useCardSwipe(options: {
  inbox?: () => InboxSwipe | undefined
  card: Readonly<Ref<HTMLElement | null>>
  enabled: () => boolean
  can: (by: Step) => boolean
  step: (by: Step) => boolean | Promise<boolean>
  moving: () => boolean
}) {
  const motion = usePreferredReducedMotion()
  const still = () => motion.value === "reduce"
  let track: SwipeTrack | null = null
  let easing = 0
  let back: (() => void) | undefined
  let unwatch: (() => void) | undefined

  const tidy = useTimeoutFn(
    (card: HTMLElement) => {
      if (track || card.style.transform) return
      card.style.transition = card.style.willChange = ""
      if (card.parentElement) card.parentElement.style.overflowX = ""
    },
    () => easing,
    { immediate: false },
  )
  const stranded = useTimeoutFn(() => back?.(), STRANDED, { immediate: false })

  function place(card: HTMLElement, offset: number, ease = 0, opacity = 1) {
    tidy.stop()
    card.style.transition = ease ? `transform ${ease}ms var(--ease-out), opacity ${ease}ms var(--ease-out)` : "none"
    card.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : ""
    card.style.opacity = opacity === 1 ? "" : String(opacity)
    card.style.willChange = ease ? "" : "transform"
    if (card.parentElement) card.parentElement.style.overflowX = "clip"
    easing = ease
    if (ease) tidy.start(card)
  }
  const settle = (card: HTMLElement) => place(card, 0, SETTLE)
  function enter(card: HTMLElement) {
    const from = arriving
    arriving = undefined
    if (!from || Date.now() - from.at > STRANDED || still()) return false
    place(card, from.by * 40, 0, 0)
    card.getBoundingClientRect()
    place(card, 0, ENTER)
    return true
  }

  function begin(x: number, y: number) {
    if (options.inbox?.()?.busy.value || back || (window.visualViewport?.scale ?? 1) > 1) return cancel()
    const card = options.card.value
    const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]") ?? false
    track = card && !typing && options.enabled() ? startSwipe(x, y, performance.now(), innerWidth) : null
  }
  function move(x: number, y: number) {
    const card = options.card.value
    if (!track || !card) return
    const dx = moveSwipe(track, x, y, performance.now())
    if (track.axis === "y") track = null
    if (dx === null || still()) return
    const inbox = options.inbox?.()
    if (inbox) return inbox.drag(dx)
    place(card, options.can(dx < 0 ? 1 : -1) ? dx : resisted(dx))
  }
  function cancel() {
    const card = options.card.value
    const moved = track?.axis === "x"
    track = null
    const inbox = options.inbox?.()
    if (inbox && moved) return inbox.cancel()
    if (card && moved) settle(card)
  }
  function end() {
    const card = options.card.value
    if (!track || !card) return cancel()
    const by = endSwipe(track, performance.now(), card.clientWidth)
    if (!by || !options.can(by)) return cancel()
    const inbox = options.inbox?.()
    if (inbox && !still()) {
      track = null
      void inbox.finish(by)
      return
    }
    const stepped = options.step(by)
    if (!stepped) return cancel()
    track = null
    if (still()) {
      if (typeof stepped !== "boolean") void stepped.catch(() => {})
      return
    }
    const arrival = (arriving = { by, at: Date.now() })
    place(card, -by * card.clientWidth, SETTLE, 0)
    const recover = (moved = true) => {
      if (back !== recover) return
      back = undefined
      stranded.stop()
      unwatch?.()
      if (!moved && arriving === arrival) arriving = undefined
      if (card.isConnected && (!moved || !enter(card))) settle(card)
    }
    back = recover
    if (typeof stepped === "boolean") unwatch = watch(options.moving, (now) => !now && recover())
    else void stepped.then(recover, () => recover(false))
    stranded.start()
  }

  function touch({ phase, x, y }: Extract<FrameMessage, { type: "touch" }>, box: FrameBox) {
    const at = [box.left + x * box.scale, box.top + y * box.scale] as const
    if (phase === "start") return begin(...at)
    if (phase === "cancel") return cancel()
    move(...at)
    if (phase === "end") end()
  }

  useEventListener(
    options.card,
    "touchstart",
    (event: TouchEvent) => {
      const card = options.card.value
      const point = event.touches[0]
      if (event.touches.length !== 1 || !point || !card || takesSideways(event.target, card)) return cancel()
      begin(point.clientX, point.clientY)
    },
    { passive: true },
  )
  useEventListener(
    options.card,
    "touchmove",
    (event: TouchEvent) => {
      const point = event.touches[0]
      if (event.touches.length !== 1 || !point) return cancel()
      move(point.clientX, point.clientY)
    },
    { passive: true },
  )
  useEventListener(options.card, "touchend", end, { passive: true })
  useEventListener(options.card, "touchcancel", cancel, { passive: true })

  onMounted(() => !options.inbox?.() && options.card.value && enter(options.card.value))
  onScopeDispose(() => {
    back = undefined
    unwatch?.()
  })

  return { touch }
}
