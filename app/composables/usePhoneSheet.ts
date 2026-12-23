const STIFFNESS = 18
const FLING = 0.3
const AHEAD = 300
const SHARE = 0.25
const TRAVEL = 24
const WINDOW = 100
const SLOP = 6

type Point = { y: number; at: number }

export function usePhoneSheet(options: {
  panel: () => HTMLElement | null | undefined
  open: () => boolean
  peek: () => void
  show: () => void
  hide: () => void
}) {
  const motion = usePreferredReducedMotion()
  const held = ref(false)
  let y: number | undefined
  let tick: ((now: number) => void) | undefined
  const loop = useRafFn(({ timestamp }) => tick?.(timestamp), { immediate: false })
  let track: { offset: number; open: boolean; points: Point[] } | null = null
  let shown = false

  const height = () => options.panel()?.offsetHeight ?? 0
  const resting = () => (options.open() ? 0 : height())
  function place(next: number) {
    y = next
    const panel = options.panel()
    if (!panel || motion.value === "reduce") return
    panel.style.setProperty("--sheet-y", `${next}px`)
    panel.style.setProperty("--sheet-shade", String(1 - next / (height() || 1)))
  }
  function rest() {
    loop.pause()
    y = undefined
    track = null
    held.value = false
    const panel = options.panel()
    panel?.style.removeProperty("--sheet-y")
    panel?.style.removeProperty("--sheet-shade")
  }
  function settle(open: boolean, speed = 0, from = y ?? resting()) {
    loop.pause()
    track = null
    const target = open ? 0 : height()
    const start = from - target
    shown = open
    if (open && !options.open()) options.show()
    const done = () => {
      if (!open && options.open()) options.hide()
      rest()
    }
    if (motion.value === "reduce" || !target === !from) return done()
    held.value = true
    const began = performance.now()
    tick = (now) => {
      const t = (now - began) / 1000
      const offset = (start + (speed * 1000 + STIFFNESS * start) * t) * Math.exp(-STIFFNESS * t)
      if (Math.abs(offset) < 0.5 && t > 0.05) return done()
      place(Math.min(Math.max(target + offset, 0), height()))
    }
    place(from)
    loop.resume()
  }
  function grab(at: number, time: number) {
    loop.pause()
    const from = y ?? resting()
    track = { offset: from - at, open: y === undefined ? options.open() : shown, points: [{ y: at, at: time }] }
    held.value = true
    options.peek()
    place(from)
  }
  function drag(at: number, time: number) {
    if (!track) return
    track.points.push({ y: at, at: time })
    while (track.points.length > 2 && time - track.points[0]!.at > WINDOW) track.points.shift()
    place(Math.min(Math.max(track.offset + at, 0), height()))
  }
  function release(time: number) {
    if (!track) return
    const { open, points } = track
    const first = points[0]!
    const last = points.at(-1)!
    const speed = time - last.at > WINDOW || last.at === first.at ? 0 : (last.y - first.y) / (last.at - first.at)
    const full = height()
    const at = y ?? resting()
    const travel = open ? at : full - at
    const ahead = open ? at + speed * AHEAD : full - at - speed * AHEAD
    const flung = Math.abs(speed) > FLING ? speed > 0 === open : travel >= TRAVEL && ahead > full * SHARE
    settle(flung ? !open : open, Math.max(-3, Math.min(3, speed)))
  }
  const cancel = () => track && settle(track.open)

  watch(options.open, (open) => {
    if (open === shown) return
    if (open) settle(true, 0, height())
    else {
      shown = false
      rest()
    }
  })
  onScopeDispose(rest)

  let press: { id: number; y: number; dragged: boolean } | null = null
  let dragged = false
  const handle = {
    pointerdown(event: PointerEvent) {
      dragged = false
      if (event.button === 0) press = { id: event.pointerId, y: event.clientY, dragged: false }
    },
    pointermove(event: PointerEvent) {
      if (press?.id !== event.pointerId) return
      if (!press.dragged) {
        if (Math.abs(event.clientY - press.y) < SLOP) return
        press.dragged = true
        if (event.currentTarget instanceof Element) event.currentTarget.setPointerCapture(event.pointerId)
        grab(press.y, event.timeStamp)
      }
      drag(event.clientY, event.timeStamp)
    },
    pointerup(event: PointerEvent) {
      if (press?.id !== event.pointerId) return
      if (press.dragged) release(event.timeStamp)
      dragged = press.dragged
      press = null
    },
    pointercancel(event: PointerEvent) {
      if (press?.id !== event.pointerId) return
      if (press.dragged) cancel()
      press = null
    },
  }

  let tapped = -Infinity
  const opener = {
    ...handle,
    pointerup(event: PointerEvent) {
      const still = press?.id === event.pointerId && !press.dragged
      handle.pointerup(event)
      if (!still) return
      tapped = event.timeStamp
      settle(true)
    },
    click(event: MouseEvent) {
      if (!dragged && event.timeStamp - tapped > 700) settle(true)
    },
  }

  return { held, settle, grab, drag, release, cancel, handle, opener }
}
