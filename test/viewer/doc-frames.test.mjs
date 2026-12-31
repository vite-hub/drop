import assert from "node:assert/strict"
import { useTimeoutFn } from "@vueuse/core"
import { test, vi } from "vite-plus/test"
import {
  computed,
  effectScope,
  nextTick,
  onScopeDispose,
  ref,
  shallowReactive,
  shallowRef,
  watch,
  watchEffect,
} from "vue"
import { arrangeDocFrames, useDocFrames } from "../../app/composables/useDocFrames.ts"
import { useDropFrame } from "../../app/composables/useDropFrame.ts"
import { useAttachmentData } from "../../app/composables/useAttachmentData.ts"
import { useViewerFrame } from "../../app/composables/useViewerFrame.ts"
import * as documents from "../../shared/documents.ts"

const doc = (id) => ({ id, srcdoc: `<h1>${id}</h1>` })

test("a host shell and early runtime ready cannot displace the outgoing app", async () => {
  vi.useFakeTimers()
  const scope = effectScope()
  const app = ref({ id: "app", src: "https://app.content.test/", rev: 1 })
  let receive
  class Frame {
    contentWindow = { postMessage: vi.fn() }
  }
  for (const [name, value] of Object.entries({
    computed,
    onScopeDispose,
    ref,
    shallowReactive,
    shallowRef,
    watch,
    HTMLIFrameElement: Frame,
    useEventListener: (_type, callback) => (receive = callback),
    usePreferredReducedMotion: () => ref("reduce"),
    useTimeoutFn,
    useRafFn: (callback) => ({ resume: callback }),
  }))
    vi.stubGlobal(name, value)
  try {
    const frames = scope.run(() =>
      useDocFrames(
        () => app.value,
        () => [],
      ),
    )
    const first = frames.shown.value
    const bind = (key) => {
      const element = new Frame()
      frames.bind(key, element)
      return element.contentWindow
    }
    const send = (source, type, fields) => receive({ source, data: { __drop: true, type, ...fields } })
    const outgoing = bind(first)
    frames.load?.(first)
    send(outgoing, "document-loaded")
    app.value = { ...app.value, rev: 2 }
    await nextTick()
    const second = frames.shown.value
    const incoming = bind(second)

    frames.load?.(second)
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(frames.top.value, first, "a slow page read leaves the outgoing app on top")

    send(incoming, "ready")
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(frames.top.value, first, "an inline ready still leaves the outgoing app on top")
    assert.equal(incoming.postMessage.mock.calls.length, 0, "settle must wait for the real document to load")

    send(incoming, "document-loaded")
    send(outgoing, "scroll-at", { id: "intro", top: 0, fraction: 0 })
    await vi.advanceTimersByTimeAsync(1_000)
    assert.equal(incoming.postMessage.mock.calls[0][0].type, "settle")
    assert.equal(frames.top.value, first, "the outgoing app stays on top until the incoming app settles")
    send(incoming, "settled")
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(frames.top.value, second)
    assert.equal(frames.frames.value.length, 1)

    app.value = { ...app.value, rev: 3 }
    await nextTick()
    const third = frames.shown.value
    send(bind(third), "document-loaded")
    send(incoming, "scroll-at", { id: "intro", top: 0, fraction: 0 })
    await vi.advanceTimersByTimeAsync(1_000)
    assert.equal(frames.top.value, second, "the outgoing app waits for the incoming one to settle")
    await vi.advanceTimersByTimeAsync(3_000)
    assert.equal(frames.top.value, third, "an app that never settles swaps in after the cap")
    assert.equal(frames.frames.value.length, 1)

    app.value = { ...app.value, rev: 4 }
    await nextTick()
    const fourth = frames.shown.value
    bind(fourth)
    frames.documentVisible()
    assert.equal(frames.top.value, third, "give the runtime time to restore scroll")
    await vi.advanceTimersByTimeAsync(3_000)
    assert.equal(frames.top.value, fourth, "a readable page replaces the old frame even without document-loaded")
    assert.equal(frames.frames.value.length, 1)

    app.value = { ...doc("app"), inlineAuthored: true }
    await nextTick()
    const inline = frames.shown.value
    bind(inline)
    assert.equal(frames.top.value, fourth)
    await vi.advanceTimersByTimeAsync(3_000)
    assert.equal(frames.top.value, inline, "inline HTML has no host to announce visibility")
  } finally {
    scope.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

function pool() {
  let keys = 0
  const loaded = new Set()
  let state = { list: [] }
  return {
    show(current, spares = []) {
      state = arrangeDocFrames(
        state,
        current,
        spares,
        (key) => loaded.has(key),
        () => ++keys,
      )
      return state
    },
    load(key) {
      loaded.add(key)
    },
    get state() {
      return state
    },
    frame: (key) => state.list.find((frame) => frame.key === key),
  }
}

test("J shows the neighbour's frame built ahead, and the frame it leaves is released", () => {
  const frames = pool()
  frames.show(doc("a"), [doc("b")])
  const [a, b] = frames.state.list
  frames.load(a.key)
  frames.load(b.key)
  const after = frames.show(doc("b"), [doc("a"), doc("c")])
  assert.equal(after.shown, b.key, "B's spare is the frame shown")
  assert.equal(after.leaving, undefined, "nothing stays on top of a spare that has loaded")
  assert.ok(!after.list.some((frame) => frame.key === a.key), "A's used frame is gone")
  assert.deepEqual(
    after.list.map(({ id }) => id),
    ["b", "a", "c"],
    "fresh frames for A and C are appended after B, so B never moves in the DOM",
  )
})

test("a move to an item with no frame ready keeps the page it leaves on top until the new one loads", () => {
  const frames = pool()
  frames.show(doc("a"))
  const a = frames.state.shown
  frames.load(a)
  const moving = frames.show(doc("b"))
  assert.equal(moving.leaving, a, "A stays on top")
  assert.notEqual(moving.shown, a, "B gets its own frame")
  const c = frames.show(doc("c"))
  assert.equal(c.leaving, a, "a second move before B loads still shows A, not B's blank frame")
  assert.ok(!c.list.some(({ id }) => id === "b"), "B's frame that never loaded is released")
  frames.load(c.shown)
  const settled = frames.show(doc("c"))
  assert.equal(settled.leaving, undefined)
  assert.deepEqual(
    settled.list.map(({ id }) => id),
    ["c"],
  )
})

test("a spare whose document no longer matches is not shown", () => {
  const frames = pool()
  frames.show(doc("a"), [doc("b")])
  const spare = frames.state.list[1].key
  const newer = { id: "b", srcdoc: "<h1>b, version 2</h1>" }
  const after = frames.show(newer, [doc("a")])
  assert.notEqual(after.shown, spare)
  assert.equal(frames.frame(after.shown).srcdoc, newer.srcdoc)
  assert.ok(!frames.frame(spare), "the stale spare is released")
})

test("a new version of the item shown loads in a second frame under the first, which goes once it has loaded", () => {
  const frames = pool()
  frames.show(doc("a"))
  const v1 = frames.state.shown
  frames.load(v1)
  const v2 = { id: "a", srcdoc: "<h1>a, version 2</h1>" }
  const swapping = frames.show(v2)
  assert.notEqual(swapping.shown, v1, "version 2 gets its own frame")
  assert.equal(swapping.leaving, v1, "version 1 stays on top, so a frame is always in view")
  assert.deepEqual(
    swapping.list.map(({ key }) => key),
    [v1, swapping.shown],
  )
  assert.equal(frames.frame(swapping.shown).srcdoc, v2.srcdoc)
  frames.load(swapping.shown)
  const settled = frames.show(v2)
  assert.equal(settled.leaving, undefined)
  assert.deepEqual(
    settled.list.map(({ key }) => key),
    [swapping.shown],
    "version 1's frame is discarded",
  )
})

test("a version published before the one in view loaded replaces it, and a reload of the same document swaps too", () => {
  const frames = pool()
  frames.show(doc("a"))
  const unloaded = frames.state.shown
  const v2 = { id: "a", srcdoc: "<h1>a, version 2</h1>" }
  const after = frames.show(v2)
  assert.equal(after.leaving, undefined, "a frame that never loaded has nothing to keep on top")
  assert.ok(!frames.frame(unloaded), "it is released")
  frames.load(after.shown)
  const reloaded = frames.show({ ...v2, rev: 1 })
  assert.equal(reloaded.leaving, after.shown)
  assert.notEqual(reloaded.shown, after.shown)
})

test("a frame on the content origin swaps the same way when its address loads again", () => {
  const frames = pool()
  const page = { id: "a", src: "https://a.content.test/", rev: 0 }
  frames.show(page)
  const first = frames.state.shown
  frames.load(first)
  assert.equal(frames.show(page).shown, first, "the same address and revision keeps its frame")
  const again = frames.show({ ...page, rev: 1 })
  assert.equal(again.leaving, first)
  assert.equal(frames.frame(again.shown).src, page.src)
})

test("an app frame follows the page its reader navigated to, so a new version scrolls to the same place", () => {
  const frames = pool()
  const app = { id: "a", src: "https://a.content.test/", place: "/", rev: 0 }
  frames.show(app)
  const first = frames.state.shown
  frames.load(first)
  assert.equal(frames.show({ ...app, place: "/guide" }).shown, first, "navigating inside the app keeps its frame")
  const next = frames.show({ ...app, src: "https://a.content.test/guide", place: "/guide", rev: 1 })
  assert.equal(frames.frame(next.leaving).place, "/guide", "the leaving frame is on the page it navigated to")
  assert.equal(frames.frame(next.shown).place, "/guide")
})

test("at most the two neighbours are kept ready", () => {
  const frames = pool()
  frames.show(doc("b"), [doc("a"), doc("c")])
  const after = frames.show(doc("b"), [doc("c"), doc("d")])
  assert.deepEqual(after.list.map(({ id }) => id).sort(), ["b", "c", "d"])
  assert.equal(frames.show(null).list.length, 0, "no document, no frames")
})

test("a version that arrives while the one before it fades in replaces that one, not the page it was fading out", () => {
  const frames = pool()
  frames.show(doc("a"))
  const v1 = frames.state.shown
  frames.load(v1)
  const v2 = frames.show({ id: "a", srcdoc: "<h1>a, version 2</h1>" }).shown
  frames.load(v2)
  const v3 = frames.show({ id: "a", srcdoc: "<h1>a, version 3</h1>" })
  assert.equal(v3.leaving, v2, "version 2, already in view, stays on top until version 3 loads")
  assert.ok(!frames.frame(v1), "version 1's frame is released")
})

test("useDropFrame skips layout reads on non-geometry messages and caches them once on geometry reads", () => {
  const scope = effectScope()
  let receive
  const getBoundingClientRect = vi.fn(() => ({ left: 10, top: 20, width: 200, height: 100 }))
  let offsetReads = 0
  const contentWindow = { postMessage: vi.fn() }
  const frameEl = {
    contentWindow,
    getBoundingClientRect,
    get offsetWidth() {
      offsetReads++
      return 400
    },
  }
  for (const [name, value] of Object.entries({
    ref,
    watch,
    nextTick,
    toValue: (value) => (typeof value === "function" ? value() : (value?.value ?? value)),
    useEventListener: (_type, callback) => (receive = callback),
  }))
    vi.stubGlobal(name, value)
  try {
    const received = []
    const frameRef = shallowRef(frameEl)
    scope.run(() =>
      useDropFrame(
        frameRef,
        undefined,
        () => [],
        (message, box) => {
          received.push(message.type)
          if (message.type === "draft-rect") {
            assert.equal(box.left, 10)
            assert.equal(box.top, 20)
            assert.equal(box.scale, 0.5)
          }
        },
      ),
    )
    receive({ source: contentWindow, data: { __drop: true, type: "ready" } })
    receive({ source: contentWindow, data: { __drop: true, type: "pointer", at: { selector: "p", x: 1, y: 2 } } })
    receive({
      source: contentWindow,
      data: {
        __drop: true,
        type: "variants",
        variants: [{ id: "a", label: "A", note: "" }],
        current: 0,
        canvas: false,
        zoom: 1,
      },
    })
    receive({ source: contentWindow, data: { __drop: true, type: "marks", count: 2 } })
    receive({
      source: contentWindow,
      data: { __drop: true, type: "media-time", index: 0, source: "a.mp4", at: 1, duration: 10 },
    })
    assert.deepEqual(received, ["ready", "pointer", "variants", "marks", "media-time"])
    assert.equal(getBoundingClientRect.mock.calls.length, 0, "non-geometry messages must not force layout")
    assert.equal(offsetReads, 0)

    receive({
      source: contentWindow,
      data: { __drop: true, type: "draft-rect", rect: { left: 0, top: 0, right: 10, bottom: 10 } },
    })
    assert.equal(getBoundingClientRect.mock.calls.length, 1, "geometry reads measure once per message")
    assert.equal(offsetReads, 1)
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})

test("unchanged spare frames match by cacheKey without reading or rebuilding srcdoc", async () => {
  const frames = pool()
  let reads = 0
  const cachedSpare = (id, cacheKey, html) => ({
    id,
    cacheKey,
    get srcdoc() {
      reads++
      return html
    },
  })
  frames.show(doc("a"), [cachedSpare("b", "b@1", "<h1>b</h1>")])
  const firstReads = reads
  const spareKey = frames.state.list[1].key
  frames.show(doc("a"), [cachedSpare("b", "b@1", "<h1>b</h1>")])
  assert.equal(frames.state.list[1].key, spareKey)
  assert.equal(reads, firstReads, "matching cacheKey must not compare srcdoc")
  frames.show(doc("a"), [cachedSpare("b", "b@2", "<h1>b v2</h1>")])
  assert.notEqual(frames.state.list[1].key, spareKey, "a changed cacheKey replaces the spare")
})

function mountViewer(drop) {
  const scope = effectScope()
  const dark = ref("light")
  const neighbour = ref({ id: "b", kind: "markdown", version: 1, content: "# B", html: "<h1>B</h1>" })
  const deferAttachments = vi.fn((item) => item.html ?? "")
  const sent = []
  let readSpares
  let receive
  for (const [name, value] of Object.entries({
    computed,
    ref,
    shallowRef,
    watch,
    watchEffect,
    onMounted: () => {},
    onScopeDispose,
    useCopy: () => ({ copy: () => {} }),
    useColorMode: () => dark,
    useMounted: () => ref(true),
    useRequestURL: () => new URL("http://localhost"),
    useAttachmentData,
    deferAttachments,
    useDocEmbeds: () => ({ reloaded: () => {} }),
    useDebounceFn: (fn) => fn,
    useEventListener: () => {},
    useToast: () => ({ add: () => {} }),
    useViewerQuiz: () => ({ receive: () => {} }),
    useDropFrame: (_frame, _origin, _spares, handler) => {
      receive = handler
      return { ready: ref(false), send: (message) => sent.push(message) }
    },
    useDocFrames: (_current, spares) => {
      readSpares = spares
      return { element: ref(null), spareElements: () => [] }
    },
  }))
    vi.stubGlobal(name, value)
  const viewer = scope.run(() =>
    useViewerFrame({
      drop,
      frame: ref(null),
      app: { files: ref({}), pages: ref([]), page: ref(""), location: ref("/") },
      pinned: ref([]),
      inset: ref(0),
      bottom: ref(0),
      width: ref("readable"),
      zen: ref(false),
      neighbours: () => [neighbour.value],
      annotations: {
        frameTool: ref("browse"),
        penStyle: ref({}),
        overlays: {},
        draftingArea: ref(null),
        popover: ref(null),
        onCancelShot: () => {},
      },
    }),
  )
  return { scope, dark, viewer, neighbour, deferAttachments, readSpares, receive, sent }
}

test("a cold HTML host receives the complete prototype once without loading the Markdown renderer", async () => {
  const renderer = vi.fn(() => documents)
  vi.doMock("../../shared/documents.ts", renderer)
  const drop = ref({
    id: "prototype",
    kind: "html",
    contentOrigin: "https://prototype.example",
    content: '<section data-variant="One">Screen</section>',
  })
  const { scope, receive, sent } = mountViewer(drop)
  try {
    receive({ type: "host", path: "/" })
    await vi.dynamicImportSettled()
    const pages = sent.filter((message) => message.type === "document")
    assert.equal(pages.length, 1)
    assert.match(pages[0].html, /<script data-drop-picker>/)
    assert.equal(renderer.mock.calls.length, 0)
  } finally {
    vi.doUnmock("../../shared/documents.ts")
    scope.stop()
    vi.unstubAllGlobals()
  }
})

test("an HTML update waits for the new image before replacing the visible frame", async () => {
  const image = Promise.withResolvers()
  vi.stubGlobal("keys", { image: (path) => path })
  vi.stubGlobal("readKept", () => image.promise)
  vi.stubGlobal("blobDataUrl", async () => "data:image/png;base64,QQ==")
  const drop = ref({ id: "a", kind: "html", version: 1, trashedAt: null, content: "<p>First version</p>" })
  const post = vi.fn(async () => {})
  vi.stubGlobal("$fetch", post)
  const { scope, viewer, receive } = mountViewer(drop)
  try {
    await vi.dynamicImportSettled()
    const updates = []
    scope.run(() => watch(viewer.srcdoc, (html) => updates.push(html.includes("data:image/png;base64,QQ=="))))
    assert.match(viewer.srcdoc.value, /First version/)
    drop.value = { ...drop.value, version: 2, content: '<img src="/f/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png">' }
    await nextTick()
    assert.deepEqual(updates, [], "the previous frame stays visible during the read")
    receive({ type: "runtime-error", kind: "error", message: "old timer" })
    await nextTick()
    assert.equal(post.mock.calls.length, 0)
    image.resolve(new Blob(["A"]))
    await vi.waitFor(() => assert.deepEqual(updates, [true]))

    receive({ type: "runtime-error", kind: "error", message: "new script" })
    await nextTick()
    assert.equal(post.mock.calls.length, 1)
    const [url, { body }] = post.mock.calls[0]
    assert.equal(url, "/api/drops/a/errors")
    assert.equal(body.version, 2)
    assert.equal(body.errors[0].message, "new script")

    const next = Promise.withResolvers()
    vi.stubGlobal("readKept", () => next.promise)
    drop.value = { ...drop.value, id: "b" }
    await nextTick()
    assert.equal(viewer.srcdoc.value, "", "a different document never borrows the previous frame")
    next.resolve(new Blob(["A"]))
    await vi.waitFor(() => assert.deepEqual(updates, [true, false, true]))
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})

test("the viewer reuses unchanged spare documents until their version or theme changes", async () => {
  const drop = ref({ id: "a", kind: "markdown", version: 1, content: "# A", html: "<h1>A</h1>" })
  const planSpy = vi.spyOn(documents, "planDocument")
  const { scope, dark, neighbour, deferAttachments, readSpares } = mountViewer(drop)
  try {
    await vi.dynamicImportSettled()
    await nextTick()
    assert.equal(deferAttachments.mock.calls.length, 1, "the current frame and live updates share one body")
    assert.equal(planSpy.mock.calls.at(-1)[3], drop.value.html)

    drop.value.html = "<h1>A v2</h1>"
    await nextTick()
    assert.equal(deferAttachments.mock.calls.length, 2)
    assert.equal(planSpy.mock.calls.at(-1)[3], drop.value.html)
    planSpy.mockClear()

    const spareCalls = () => planSpy.mock.calls.filter(([, content]) => content === "# B").length

    const first = readSpares()
    assert.equal(first.length, 1)
    assert.equal(spareCalls(), 1, "first spare build calls planDocument once")

    const second = readSpares()
    assert.equal(second[0].srcdoc, first[0].srcdoc)
    assert.equal(spareCalls(), 1, "unchanged spare reuses cached srcdoc without rebuilding")

    neighbour.value = { ...neighbour.value, version: 2, html: "<h1>B v2</h1>" }
    const third = readSpares()
    assert.equal(spareCalls(), 2, "new version invalidates spare cache")
    assert.notEqual(third[0].cacheKey, first[0].cacheKey)

    dark.value = "dark"
    await nextTick()
    assert.equal(deferAttachments.mock.calls.filter(([item]) => item.id === "a").length, 2)
    const fourth = readSpares()
    assert.equal(spareCalls(), 3, "theme change invalidates spare cache")
    assert.notEqual(fourth[0].cacheKey, third[0].cacheKey)
  } finally {
    planSpy.mockRestore()
    scope.stop()
    vi.unstubAllGlobals()
  }
})
