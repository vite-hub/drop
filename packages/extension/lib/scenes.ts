export interface Scene {
  depth: number
  steps: { top: number; attributes: Record<string, string | null> }[]
}

declare global {
  var dropScenes: { played: WeakMap<Element, Scene>; shown: WeakSet<Element> } | undefined
}

export async function recordScenes() {
  const start = scrollY
  const end = document.documentElement.scrollHeight - innerHeight
  const step = Math.max(innerHeight / 4, end / 60)
  const played = new WeakMap<Element, Scene>()
  const shown = new WeakSet<Element>()
  globalThis.dropScenes = { played, shown }
  if (end < 1) return

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- recordScenes runs inside the page
  async function settle() {
    for (let frame = 0; frame < 3; frame++) {
      if (document.hidden) {
        document.dispatchEvent(new Event("scroll", { bubbles: true }))
        document.dispatchEvent(new Event("drop-frame"))
      }
      await new Promise<unknown>((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.addEventListener("message", resolve, { once: true })
        port1.start()
        if (document.hidden) return port2.postMessage(0)
        requestAnimationFrame(resolve)
        setTimeout(resolve, 200)
      })
      for (const animation of document.getAnimations()) if ("transitionProperty" in animation) animation.finish()
    }
  }

  const { documentElement: root, body } = document
  const lookOf = (el: Element) =>
    Array.from(el.attributes, ({ name, value }) => [name, value] as const).filter(([name]) =>
      (el === root || el === body ? /^(class|data-.*)$/ : /^(class|style|hidden|open|aria-.*|data-.*)$/).test(name),
    )

  const offsets: number[] = []
  const looks = new Map<Element, string[]>()
  for (let y = 0; ; y = Math.min(end, y + step)) {
    scrollTo({ top: y, behavior: "instant" })
    await settle()
    for (const el of [root, body, ...body.querySelectorAll("*")]) {
      const seen = looks.get(el) ?? []
      looks.set(el, seen)
      seen[offsets.length] = JSON.stringify(lookOf(el))
      const { visibility, display } = getComputedStyle(el)
      if (visibility === "visible" && display !== "none") shown.add(el)
    }
    offsets.push(y)
    if (y >= end) break
  }

  const bottom = scrollY
  const changing = [...looks]
    .filter(([, seen]) => seen.some((look) => look !== seen.at(-1)))
    .map(([el, seen]) => {
      const chain: Element[] = []
      for (let up = el.parentElement ?? root; !chain.includes(up); up = up.parentElement ?? root) chain.push(up)
      return { el, seen, chain, tops: chain.map((up) => up.getBoundingClientRect().top) }
    })
  scrollTo({ top: 0, behavior: "instant" })
  await settle()
  for (const { el, seen, chain, tops } of changing) {
    const back = JSON.stringify(lookOf(el))
    const first = seen.find(Boolean)
    const once = back !== first && back === seen.at(-1)
    if (once) continue
    seen[0] = back
    const moves = (up: Element, at: number) => Math.abs(up.getBoundingClientRect().top - tops[at]! - bottom) < 2
    const depth = Math.max(0, chain.findIndex(moves))
    const { top } = chain[depth]!.getBoundingClientRect()
    // SAFETY: lookOf wrote these lists a few lines up.
    // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization
    const states = seen.map((look) => new Map(JSON.parse(look ?? seen[0]) as [string, string][]))
    const names = [...new Set(states.flatMap((state) => [...state.keys()]))].filter((name) =>
      states.some((state) => state.get(name) !== states[0]!.get(name)),
    )
    const steps = states.flatMap((state, at) => {
      if (at && seen[at] === seen[at - 1]) return []
      const y = at ? (offsets[at - 1]! + offsets[at]!) / 2 : -1e6
      const attributes = Object.fromEntries(names.map((name) => [name, state.get(name) ?? null]))
      return [{ top: Number(((top - y) / innerHeight).toFixed(3)), attributes }]
    })
    played.set(el, { depth, steps })
  }
  scrollTo({ top: start, behavior: "instant" })
  await settle()
}
