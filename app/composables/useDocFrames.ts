export type DocFrame = { key: number; id: string; srcdoc: string }
type Doc = Omit<DocFrame, "key">
export type DocFrames = { list: DocFrame[]; shown?: number; leaving?: number }

const same = (frame: DocFrame, doc: Doc) => frame.id === doc.id && frame.srcdoc === doc.srcdoc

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
  else if (was?.id === current.id) shown = was.srcdoc === current.srcdoc ? was : { ...was, srcdoc: current.srcdoc }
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
    .map((frame) => (frame.key === shown?.key ? shown : frame))
  if (shown && !list.includes(shown)) list.push(shown)
  for (const doc of wanted)
    if (!list.some((frame) => frame.key !== shown?.key && frame.key !== leaving && same(frame, doc)))
      list.push({ key: newKey(), ...doc })
  return { list, shown: shown?.key, leaving }
}

export function useDocFrames(current: () => Doc | null, spares: () => Doc[]) {
  let keys = 0
  const state = shallowRef<DocFrames>({ list: [] })
  const loaded = shallowReactive(new Set<number>())
  const elements = shallowReactive(new Map<number, HTMLIFrameElement>())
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
    }
    const reloads = before.list.find(({ key }) => key === after.shown)
    if (reloads && !after.list.includes(reloads)) loaded.delete(reloads.key)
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
  return {
    frames: computed(() => state.value.list),
    shown: computed(() => state.value.shown),
    top: computed(() => state.value.leaving ?? state.value.shown),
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
      painting.add(key)
      painted.resume()
    },
  }
}
