import { type FrameMessage, parseFrameMessage } from "#shared/frame-messages"
import { promiseTimeout } from "@vueuse/core"

type Doc = { id: string; srcdoc?: string; src?: string; place?: string; rev?: number }
type DocFrame = Doc & { key: number }
export type DocFrames = { list: DocFrame[]; shown?: number; leaving?: number }
type ScrollAt = Omit<Extract<FrameMessage, { type: "scroll-at" }>, "type">

const FADE_MS = 150
const READ_MS = 400
const SETTLE_MS = 3000

const same = (frame: Doc, doc: Doc) =>
  frame.id === doc.id && frame.srcdoc === doc.srcdoc && frame.src === doc.src && frame.rev === doc.rev

export function arrangeDocFrames(
  state: DocFrames,
  current: Doc | null,
  spares: Doc[],
  loaded: (key: number) => boolean,
  newKey: () => number,
): DocFrames {
  const was = state.list.find((frame) => frame.key === state.shown)
  const wasSpare = (frame: DocFrame) => frame.key !== state.shown && frame.key !== state.leaving
  let shown: DocFrame | undefined
  let leaving = state.leaving
  if (!current) leaving = undefined
  else if (was && same(was, current)) shown = was.place === current.place ? was : { ...was, place: current.place }
  else {
    shown = state.list.find((frame) => wasSpare(frame) && same(frame, current)) ?? { key: newKey(), ...current }
    leaving ??= was && loaded(was.key) ? was.key : undefined
  }
  if (shown && loaded(shown.key)) leaving = undefined
  const wanted = spares.filter((doc) => doc.id !== current?.id)
  const list = state.list
    .filter(
      (frame) =>
        frame.key === shown?.key ||
        frame.key === leaving ||
        (wasSpare(frame) && wanted.some((doc) => same(frame, doc))),
    )
    .map((frame) => (shown && frame.key === shown.key ? shown : frame))
  if (shown && !list.includes(shown)) list.push(shown)
  for (const doc of wanted)
    if (!list.some((frame) => frame.key !== shown?.key && frame.key !== leaving && same(frame, doc)))
      list.push({ key: newKey(), ...doc })
  return { list, shown: shown?.key, leaving }
}

/** `prepare` names messages the incoming version gets before it settles, such as the canvas camera to open at. */
export function useDocFrames(
  current: () => Doc | null,
  spares: () => Doc[],
  prepare: () => Record<string, unknown>[] = () => [],
) {
  let keys = 0
  const state = shallowRef<DocFrames>({ list: [] })
  const loaded = shallowReactive(new Set<number>())
  const elements = shallowReactive(new Map<number, HTMLIFrameElement>())
  const fading = ref<number>()
  const motion = usePreferredReducedMotion()
  const seen = new Map<number, Set<"load" | "ready">>()
  function arrange() {
    const before = state.value
    const after = arrangeDocFrames(
      before,
      current(),
      spares(),
      (key) => loaded.has(key),
      () => ++keys,
    )
    for (const { key } of before.list) {
      if (after.list.some((frame) => frame.key === key)) continue
      loaded.delete(key)
      elements.delete(key)
      seen.delete(key)
    }
    state.value = after
  }
  watch([current, spares], arrange, { immediate: true })
  const painting = new Set<number>()
  const painted = useRafFn(
    () => {
      for (const key of painting) if (state.value.list.some((frame) => frame.key === key)) loaded.add(key)
      painting.clear()
      arrange()
    },
    { once: true, immediate: false },
  )

  const answers = new Map<number, (message: FrameMessage) => void>()
  const frameOf = (key?: number) => state.value.list.find((frame) => frame.key === key)
  const post = (key: number, message: Record<string, unknown>) =>
    elements.get(key)?.contentWindow?.postMessage({ __drop: true, ...message }, "*")
  async function ask(key: number, message: Record<string, unknown>, reply: FrameMessage["type"], timeout: number) {
    const answer = new Promise<FrameMessage>((resolve) =>
      answers.set(key, (received) => received.type === reply && resolve(received)),
    )
    post(key, message)
    const received = await Promise.race([answer, promiseTimeout(timeout).then(() => null)])
    answers.delete(key)
    return received
  }
  async function reveal(key: number) {
    const shown = frameOf(key)
    const leaving = frameOf(state.value.leaving)
    const still = () => state.value.shown === key && !loaded.has(key)
    const sibling = leaving && leaving.id === shown?.id ? leaving : undefined
    let at: ScrollAt | null = null
    if (sibling && sibling.place === shown?.place) {
      const answer = await ask(sibling.key, { type: "scroll-read" }, "scroll-at", READ_MS)
      if (answer?.type === "scroll-at") at = { id: answer.id, top: answer.top, fraction: answer.fraction }
    }
    if (!still()) return
    if (sibling) for (const message of prepare()) post(key, message)
    await ask(key, { type: "settle", ...(at ? { at } : {}) }, "settled", SETTLE_MS)
    if (!still()) return
    if (sibling && motion.value !== "reduce") {
      fading.value = state.value.leaving
      await promiseTimeout(FADE_MS)
      fading.value = undefined
      if (!still()) return
    }
    loaded.add(key)
    arrange()
  }
  function saw(key: number, what: "load" | "ready") {
    const events = seen.get(key) ?? new Set()
    if (events.has(what) || !frameOf(key)) return
    seen.set(key, events.add(what))
    if (events.size === 2 && key === state.value.shown && state.value.leaving !== undefined) void reveal(key)
  }
  useEventListener("message", (event: MessageEvent) => {
    const key = [...elements].find(([, element]) => element.contentWindow === event.source)?.[0]
    const message = key === undefined ? null : parseFrameMessage(event.data)
    if (key === undefined || !message) return
    if (message.type === "ready") saw(key, "ready")
    answers.get(key)?.(message)
  })

  return {
    frames: computed(() => state.value.list),
    shown: computed(() => state.value.shown),
    top: computed(() => state.value.leaving ?? state.value.shown),
    fading,
    element: computed(() => (state.value.shown === undefined ? null : (elements.get(state.value.shown) ?? null))),
    spareElements: () =>
      state.value.list.flatMap(({ key }) => {
        const element = key === state.value.shown || key === state.value.leaving ? undefined : elements.get(key)
        return element ? [element] : []
      }),
    bind(key: number, element: unknown) {
      if (element instanceof HTMLIFrameElement && elements.get(key) !== element) elements.set(key, element)
    },
    load(key: number) {
      if (key === state.value.shown && state.value.leaving !== undefined) {
        void promiseTimeout(SETTLE_MS).then(() => saw(key, "ready"))
        return saw(key, "load")
      }
      painting.add(key)
      painted.resume()
    },
  }
}
