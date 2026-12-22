type Observer = "IntersectionObserver" | "ResizeObserver"

const entries: Record<Observer, (target: Element) => object> = {
  IntersectionObserver(target) {
    const rect = target.getBoundingClientRect()
    return {
      target,
      time: performance.now(),
      isIntersecting: true,
      intersectionRatio: 1,
      boundingClientRect: rect,
      intersectionRect: rect,
      rootBounds: null,
    }
  },
  ResizeObserver(target) {
    const { paddingLeft, paddingTop, paddingRight, paddingBottom } = getComputedStyle(target)
    const [left, top, right, bottom] = [paddingLeft, paddingTop, paddingRight, paddingBottom].map(parseFloat)
    const width = target.clientWidth - left! - right!
    const height = target.clientHeight - top! - bottom!
    const { width: inlineSize, height: blockSize } = target.getBoundingClientRect()
    return {
      target,
      contentRect: new DOMRect(left, top, width, height),
      contentBoxSize: [{ inlineSize: width, blockSize: height }],
      borderBoxSize: [{ inlineSize, blockSize }],
    }
  },
}

function tellOnce(name: Observer) {
  // SAFETY: both observers take a callback and options, and only `observe` is used here.
  const Native = window[name] as new (...args: unknown[]) => IntersectionObserver
  const observer = class extends Native {
    #report: (target: Element) => void
    #told = new WeakSet<Element>()

    constructor(callback: (list: unknown[], observer: unknown) => void, options?: unknown) {
      super(callback, options)
      this.#report = (target) => callback.call(this, [entries[name](target)], this)
    }

    override observe(target: Element) {
      super.observe(target)
      if (!document.hidden || this.#told.has(target)) return
      this.#told.add(target)
      queueMicrotask(() => this.#report(target))
    }
  }
  Object.assign(window, { [name]: observer })
}

function runFrames() {
  const frames = new Map<number, FrameRequestCallback>()
  const request = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  window.requestAnimationFrame = (callback) => {
    const id = request((time) => {
      frames.delete(id)
      callback(time)
    })
    frames.set(id, callback)
    return id
  }
  window.cancelAnimationFrame = (id) => {
    frames.delete(id)
    cancel(id)
  }
  document.addEventListener("drop-frame", () => {
    const due = Array.from(frames)
    for (const [id, callback] of due) {
      window.cancelAnimationFrame(id)
      callback(performance.now())
    }
  })
}

function keepDrawings() {
  const { prototype } = HTMLCanvasElement
  const native: (type: string, options?: WebGLContextAttributes) => RenderingContext | null = Reflect.get(
    prototype,
    "getContext",
  )
  Object.assign(prototype, {
    getContext(this: HTMLCanvasElement, type: string, options?: WebGLContextAttributes) {
      return native.call(this, type, /webgl/.test(type) ? { ...options, preserveDrawingBuffer: true } : options)
    },
  })
}

export default defineContentScript({
  registration: "runtime",
  matches: [],
  world: "MAIN",
  runAt: "document_start",
  main() {
    if (!document.hidden) return
    tellOnce("IntersectionObserver")
    tellOnce("ResizeObserver")
    runFrames()
    keepDrawings()
  },
})
