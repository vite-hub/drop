export interface Scene {
  depth: number
  steps: { top: number; attributes: Record<string, string | null> }[]
}

declare global {
  var dropScenes:
    | { played: WeakMap<Element, Scene>; shown: WeakSet<Element>; films: Map<Element, string[]> }
    | undefined
}

export async function recordScenes() {
  const start = scrollY
  const end = document.documentElement.scrollHeight - innerHeight
  const step = Math.max(innerHeight / 4, end / 60)
  const played = new WeakMap<Element, Scene>()
  const shown = new WeakSet<Element>()
  const films = new Map<Element, string[]>()
  globalThis.dropScenes = { played, shown, films }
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
        const next = document.hidden ? resolve : () => requestAnimationFrame(resolve)
        port1.addEventListener("message", next, { once: true })
        port1.start()
        port2.postMessage(0)
        if (!document.hidden) setTimeout(resolve, 200)
      })
      for (const animation of document.getAnimations()) if ("transitionProperty" in animation) animation.finish()
    }
  }

  const { documentElement: root, body } = document
  const lookOf = (el: Element) =>
    Array.from(el.attributes, ({ name, value }) => [name, value] as const).filter(([name]) =>
      (el === root || el === body ? /^(class|data-.*)$/ : /^(class|style|hidden|open|aria-.*|data-.*)$/).test(name),
    )

  const MAX_FRAMES = 8
  const reels = new Map<
    HTMLCanvasElement,
    { looks: Uint8ClampedArray[]; frames: string[]; cuts: number[]; at: number }
  >()
  const restless = new WeakSet<HTMLCanvasElement>()
  const sample = Object.assign(document.createElement("canvas"), { width: 32, height: 32 }).getContext("2d", {
    willReadFrequently: true,
  })!

  function glance(canvas: HTMLCanvasElement): Uint8ClampedArray | undefined {
    sample.clearRect(0, 0, 32, 32)
    try {
      sample.drawImage(canvas, 0, 0, 32, 32)
      const { data } = sample.getImageData(0, 0, 32, 32)
      return data.some((value, index) => value !== data[index % 4]) ? data : undefined
    } catch {
      return undefined
    }
  }

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- recordScenes runs inside the page
  const withFrame = (look: string, frame: number) => JSON.stringify([...JSON.parse(look), ["data-draw", String(frame)]])

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- recordScenes runs inside the page
  const alike = (a: Uint8ClampedArray, b: Uint8ClampedArray, slack = 12) =>
    a.reduce((count, value, index) => count + Number(Math.abs(value - b[index]!) > slack), 0) < 16

  let patience = 3000
  async function rest() {
    while (patience > 0 && [...document.images].some((image) => !image.complete && image.loading !== "lazy")) {
      const before = performance.now()
      await settle()
      patience -= performance.now() - before
    }
    for (const until = performance.now() + 200; performance.now() < until;) await settle()
  }

  async function film(index: number, moved: boolean) {
    const canvases = [...document.querySelectorAll("canvas")].filter((canvas) => {
      const { top, bottom, width } = canvas.getBoundingClientRect()
      return width && bottom > 0 && top < innerHeight && canvas.checkVisibility() && !restless.has(canvas)
    })
    if (canvases.length && moved) await rest()
    for (const canvas of canvases) {
      const reel = reels.get(canvas) ?? { looks: [], frames: [], cuts: [], at: 0 }
      const last = reel.looks[reel.at]
      let look = glance(canvas)
      if (!look || (last && alike(last, look))) continue
      let still = false
      for (let tries = 0; tries < 6 && !still; tries++) {
        await rest()
        const next = glance(canvas)
        still = !!next && alike(look, next, tries < 5 ? 6 : 12)
        look = next ?? look
      }
      const known = reel.looks.findIndex((other) => alike(other, look!))
      if (!still || (known < 0 && reel.looks.length === MAX_FRAMES)) {
        restless.add(canvas)
        reels.delete(canvas)
        continue
      }
      if (known < 0) reel.frames.push(canvas.toDataURL("image/webp", 0.9))
      reel.at = known < 0 ? reel.looks.push(look) - 1 : known
      reels.set(canvas, reel)
    }
    for (const reel of reels.values()) reel.cuts[index] = reel.at
  }

  const offsets: number[] = []
  const looks = new Map<Element, string[]>()
  const current = new Map<Node, string>()
  function invalidate(records: MutationRecord[]) {
    for (const record of records) {
      if (record.type === "childList") current.clear()
      else current.delete(record.target)
    }
  }
  const observer = new MutationObserver(invalidate)
  observer.observe(root, { attributes: true })
  observer.observe(body, { attributes: true, childList: true, subtree: true })
  try {
    for (let y = 0; ; y = Math.min(end, y + step)) {
      scrollTo({ top: y, behavior: "instant" })
      await settle()
      invalidate(observer.takeRecords())
      let moved = false
      for (const el of [root, body, ...body.querySelectorAll("*")]) {
        const seen = looks.get(el) ?? []
        if (!seen.length) looks.set(el, seen)
        let look = current.get(el)
        if (!look) {
          look = JSON.stringify(lookOf(el))
          current.set(el, look)
        }
        seen[offsets.length] = look
        moved ||= seen.at(-1) !== seen.at(-2)
        if (shown.has(el)) continue
        const { visibility, display } = getComputedStyle(el)
        if (visibility === "visible" && display !== "none") shown.add(el)
      }
      await film(offsets.length, moved)
      offsets.push(y)
      if (y >= end) break
    }
  } finally {
    observer.disconnect()
  }

  for (const [canvas, { frames, cuts }] of reels) {
    if (frames.length < 2) continue
    films.set(canvas, frames)
    const seen = looks.get(canvas)
    seen?.forEach((look, index) => (seen[index] = withFrame(look, cuts[index] ?? 0)))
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
    const first = seen.find(Boolean)
    const back = films.has(el) && first ? first : JSON.stringify(lookOf(el))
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
