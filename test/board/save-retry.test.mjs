import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { generateKeyBetween } from "fractional-indexing"
import ts from "typescript"
import { useRafFn, useTimeoutFn } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { ref } from "vue"
import { saveRetryDelay } from "../../app/utils/backoff.ts"
import { base64 } from "../../shared/utils/bytes.ts"
import { emptyBoard, mergeElements } from "../../shared/board.ts"

test("a board save that keeps failing waits twice as long each time, then keeps trying once a minute", () => {
  const delays = [1, 2, 3, 4, 5, 6, 20].map((failures) => saveRetryDelay(failures))
  assert.deepEqual(delays, [5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000])
})

afterEach(() => vi.useRealTimers())

const source = readFileSync(new URL("../../app/components/viewer/ViewerBoard.client.vue", import.meta.url), "utf8")
const syncSource = source.slice(source.indexOf("function restoreSnapshot("), source.indexOf("</script>"))
const code = ts.transpileModule(syncSource, { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText

function viewerSync(unsaved, fetch, emit = () => {}, { page = { hidden: false }, props = {}, report } = {}) {
  return new Function(
    "props",
    "emit",
    "saving",
    "unsaved",
    "$fetch",
    "reportClientError",
    "httpStatus",
    "errorText",
    "saveRetryDelay",
    "window",
    "document",
    "requestAnimationFrame",
    "ref",
    "useTimeoutFn",
    "useRafFn",
    "base64",
    `${code}; return { sync, restoreSnapshot }`,
  )(
    { drop: { id: "board" }, ...props },
    emit,
    {},
    unsaved,
    fetch,
    report ??
      ((kind, error) => {
        if (kind === "board-pull") throw error
      }),
    (error) => error.status,
    () => "refused",
    saveRetryDelay,
    { addEventListener() {}, removeEventListener() {} },
    page,
    () => {},
    ref,
    useTimeoutFn,
    useRafFn,
    base64,
  )
}

test("an imported board saves its normalized layer indices with the first reorder, not on load", async () => {
  vi.useFakeTimers()
  const stored = emptyBoard()
  stored.elements = ["back", "middle", "front"].map((id) => ({
    id,
    version: 1,
    versionNonce: 10,
    index: null,
  }))
  const original = structuredClone(stored.elements)
  const emit = vi.fn()
  const post = vi.fn(({ elements, indexRepairs }) => mergeElements(stored, elements, undefined, indexRepairs))
  const fetch = async (_url, options) => {
    if (options.method === "POST") return post(options.body)
    return { snapshot: structuredClone(stored), decisionRevision: 42 }
  }
  const { sync, restoreSnapshot } = viewerSync({}, fetch, emit)
  const ex = {
    restoreElements: (elements) => {
      let previous = null
      return elements.map((element) => {
        if (element.index) {
          previous = element.index
          return element
        }
        previous = generateKeyBetween(previous, null)
        return { ...element, index: previous, version: element.version + 1, versionNonce: 99 }
      })
    },
  }
  let scene = restoreSnapshot(ex, original)
  const api = {
    getSceneElements: () => [],
    getSceneElementsIncludingDeleted: () => scene,
  }
  const board = sync(ex, api, original, true)
  board.onChange(scene)
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(post.mock.calls.length, 0)
  assert.deepEqual(emit.mock.lastCall, ["revision", 42])

  const [back, middle, front] = scene
  scene = [middle, front, { ...back, index: "a3", version: 2, versionNonce: 11 }]
  board.onChange(scene)
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(post.mock.calls.length, 1)
  assert.deepEqual(restoreSnapshot(ex, stored.elements), scene)
  assert.deepEqual(emit.mock.lastCall, ["revision", 42])
  board.stop()
})

test("a rejected edit stays out of board previews until a later save succeeds", async () => {
  vi.useFakeTimers()
  const scene = [{ id: "one", version: 1 }]
  const api = { getSceneElements: () => scene, getSceneElementsIncludingDeleted: () => scene, getFiles: () => ({}) }
  const exportToBlob = vi.fn(async () => new Blob(["png"]))
  const save = vi.fn().mockRejectedValueOnce({ status: 413 }).mockResolvedValue({})
  const previews = vi.fn()
  const { sync } = viewerSync({}, async (url, options) => {
    if (url.endsWith("/images")) return previews(options.body)
    if (options.method === "POST") return save()
    return { snapshot: { elements: scene } }
  })
  const board = sync({ restoreElements: (elements) => elements, exportToBlob }, api, [], true)
  board.onChange(scene)
  await vi.advanceTimersByTimeAsync(1500)
  assert.equal(exportToBlob.mock.calls.length, 0)
  assert.equal(previews.mock.calls.length, 0)
  scene[0].version++
  board.onChange(scene)
  await vi.advanceTimersByTimeAsync(4700)
  assert.equal(save.mock.calls.length, 2)
  assert.deepEqual(previews.mock.lastCall, [{ images: [{ frame: "overview", png: "cG5n" }] }])
  await board.stop()
})

for (const change of ["close", "save"])
  test(`a board ${change} during export skips the previous scene's remaining frames and upload`, async () => {
    vi.useFakeTimers()
    const scene = Array.from({ length: 20 }, (_, i) => ({ id: String(i), type: "frame", version: 1 }))
    const api = { getSceneElements: () => scene, getSceneElementsIncludingDeleted: () => scene, getFiles: () => ({}) }
    const overview = Promise.withResolvers()
    const exportToBlob = vi.fn(() => overview.promise)
    const previews = vi.fn()
    const { sync } = viewerSync({}, async (url, options) => {
      if (url.endsWith("/images")) return previews(options.body)
      return { snapshot: { elements: scene } }
    })
    const board = sync({ restoreElements: (elements) => elements, exportToBlob }, api, scene, true)
    await vi.advanceTimersByTimeAsync(1500)
    assert.equal(exportToBlob.mock.calls.length, 1)
    if (change === "close") await board.stop()
    else {
      scene[0].version++
      board.onChange(scene)
      await vi.advanceTimersByTimeAsync(700)
    }
    overview.resolve(new Blob(["png"]))
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(exportToBlob.mock.calls.length, 1)
    assert.equal(previews.mock.calls.length, 0)
    if (change === "save") {
      await vi.advanceTimersByTimeAsync(4000)
      assert.equal(previews.mock.calls.length, 1)
      assert.equal(previews.mock.lastCall[0].images.length, 21)
      await board.stop()
    }
  })

test("a slow board preview cannot overwrite the next saved scene", async () => {
  vi.useFakeTimers()
  const scene = [{ id: "one", version: 1 }]
  const api = { getSceneElements: () => scene, getSceneElementsIncludingDeleted: () => scene, getFiles: () => ({}) }
  const exportToBlob = async () => new Blob([String(scene[0].version)])
  const first = Promise.withResolvers()
  const writes = []
  const { sync } = viewerSync({}, async (url, options) => {
    if (url.endsWith("/images")) {
      const version = atob(options.body.images[0].png)
      if (version === "1") await first.promise
      writes.push(version)
    }
    return { snapshot: { elements: scene } }
  })
  const board = sync({ restoreElements: (elements) => elements, exportToBlob }, api, scene, true)
  await vi.advanceTimersByTimeAsync(1500)
  scene[0].version++
  board.onChange(scene)
  await vi.advanceTimersByTimeAsync(4700)
  first.resolve()
  await vi.advanceTimersByTimeAsync(0)
  assert.deepEqual(writes, ["1", "2"])
  await board.stop()
})

for (const status of [429, 503, 403, 413])
  test(`board sync ${status}: retries transient failures and parks permanent refusals`, async () => {
    vi.useFakeTimers()
    const unsaved = { value: undefined }
    const post = vi.fn().mockRejectedValueOnce({ status }).mockResolvedValue({})
    const scene = [{ id: "one", version: 1 }]
    const api = { getSceneElementsIncludingDeleted: () => scene, getSceneElements: () => [] }
    const { sync } = viewerSync(unsaved, (_url, options) =>
      options?.method === "POST" ? post() : Promise.resolve({ snapshot: { elements: [] } }),
    )
    const board = sync({ restoreElements: (elements) => elements }, api, [], true)
    board.onChange(scene)
    await vi.advanceTimersByTimeAsync(700)
    assert.equal(post.mock.calls.length, 1)
    assert.ok(unsaved.value)
    // Selection/pointer callbacks carry the same versions and must neither postpone nor restart a save.
    for (let n = 0; n < 120; n++) {
      board.onChange(scene)
      await vi.advanceTimersByTimeAsync(1000)
    }
    const transient = status === 429 || status === 503
    assert.equal(post.mock.calls.length, transient ? 2 : 1)
    assert.equal(unsaved.value === undefined, transient)
    board.stop()
    await vi.advanceTimersByTimeAsync(0)
  })

for (const kind of ["MCP note", "layer reorder"])
  test(`a commenter can answer after polling a normalized ${kind}, but not on a stale scene`, async () => {
    vi.useFakeTimers()
    const first = { id: "first", version: 1, versionNonce: 10, index: "a0" }
    const second = { id: "second", version: 1, versionNonce: 20, index: "a1" }
    const initial = [first, second]
    const elements =
      kind === "MCP note"
        ? [...initial, { id: "note", version: 1, versionNonce: 30, index: null }]
        : [{ ...first, version: 2, index: "a2" }, second]
    const emit = vi.fn()
    let snapshot = { snapshot: { elements }, decisionRevision: 42 }
    const fetch = vi.fn(async () => snapshot)
    const { sync, restoreSnapshot } = viewerSync({}, fetch, emit)
    const ex = {
      restoreElements: (input) =>
        input.map((element, index) =>
          element.index && (!index || input[index - 1].index < element.index)
            ? { ...element }
            : { ...element, index: `a${index}`, version: element.version + 1, versionNonce: 99 },
        ),
      reconcileElements: (local, remote) =>
        Array.from(new Map([...local, ...remote].map((element) => [element.id, element])).values()).sort(
          (left, right) => (left.index < right.index ? -1 : 1),
        ),
      CaptureUpdateAction: { NEVER: "NEVER" },
    }
    let scene = restoreSnapshot(ex, initial)
    const api = {
      getSceneElementsIncludingDeleted: () => scene,
      getAppState: () => ({}),
      updateScene: ({ elements: updated }) => {
        scene = updated
      },
    }
    const board = sync(ex, api, initial, false)
    await vi.advanceTimersByTimeAsync(3000)
    assert.deepEqual(
      scene.map(({ id }) => id),
      kind === "MCP note" ? ["first", "second", "note"] : ["second", "first"],
    )
    assert.deepEqual(emit.mock.lastCall, ["revision", 42])
    assert.equal(fetch.mock.calls.length, 1)

    snapshot = { ...snapshot, decisionRevision: 43 }
    scene = scene.map((element) => ({ ...element, version: element.version + 1 }))
    await vi.advanceTimersByTimeAsync(3000)
    assert.deepEqual(emit.mock.lastCall, ["revision", null])
    board.stop()
  })

test("a remote edit restores only the changed shape when layers stay in place", async () => {
  vi.useFakeTimers()
  const first = { id: "first", index: "a0", version: 1, versionNonce: 10 }
  const second = { id: "second", index: "a1", version: 1, versionNonce: 20 }
  const edited = { ...second, versionNonce: 15, x: 42 }
  const emit = vi.fn()
  const { sync } = viewerSync({}, async () => ({ snapshot: { elements: [first, edited] }, decisionRevision: 42 }), emit)
  const ex = {
    restoreElements: vi.fn((elements) => elements),
    reconcileElements: (local, remote) => [local[0], ...remote],
    CaptureUpdateAction: { NEVER: "NEVER" },
  }
  let scene = [first, second]
  const api = {
    getSceneElementsIncludingDeleted: () => scene,
    getAppState: () => ({}),
    updateScene: ({ elements }) => (scene = elements),
  }
  const board = sync(ex, api, scene, false, scene)
  await vi.advanceTimersByTimeAsync(3000)
  assert.deepEqual(scene, [first, edited])
  assert.deepEqual(emit.mock.lastCall, ["revision", 42])
  assert.deepEqual(ex.restoreElements.mock.calls[0][0], [edited])
  board.stop()
})

function pollingBoard(fetch, options) {
  const { sync, restoreSnapshot } = viewerSync({}, fetch, () => {}, options)
  const ex = {
    restoreElements: (elements) => elements,
    reconcileElements: (local, remote) => [...new Map([...local, ...remote].map((e) => [e.id, e])).values()],
    CaptureUpdateAction: { NEVER: "NEVER" },
  }
  const first = { id: "first", version: 1, versionNonce: 10, index: "a0" }
  const view = { scene: restoreSnapshot(ex, [first]) }
  const api = {
    getSceneElements: () => [],
    getSceneElementsIncludingDeleted: () => view.scene,
    getAppState: () => ({}),
    updateScene: ({ elements }) => (view.scene = elements),
  }
  view.board = sync(ex, api, [first], Boolean(options.canEdit))
  return view
}
const gets = (fetch) => fetch.mock.calls.filter(([, options]) => options?.method !== "POST").length

test("a live board asks less and less while untouched, and a notice, a reconnect or a shown tab asks at once", async () => {
  vi.useFakeTimers()
  let stored = [{ id: "first", version: 1, versionNonce: 10, index: "a0" }]
  const fetch = vi.fn(async () => ({ snapshot: { elements: structuredClone(stored) }, decisionRevision: 1 }))
  const page = { hidden: false }
  const view = pollingBoard(fetch, { page, props: { live: true } })
  await vi.advanceTimersByTimeAsync(60_000)
  assert.equal(fetch.mock.calls.length, 4)
  await vi.advanceTimersByTimeAsync(60_000)
  assert.equal(fetch.mock.calls.length, 6)

  stored = [...stored, { id: "second", version: 1, versionNonce: 20, index: "a1" }]
  view.board.wake(true, 1)
  await vi.advanceTimersByTimeAsync(0)
  assert.equal(fetch.mock.calls.length, 7)
  assert.equal(view.scene.length, 2)
  view.board.wake(true)
  await vi.advanceTimersByTimeAsync(0)
  assert.equal(fetch.mock.calls.length, 8)
  await vi.advanceTimersByTimeAsync(5900)
  assert.equal(fetch.mock.calls.length, 8)
  await vi.advanceTimersByTimeAsync(100)
  assert.equal(fetch.mock.calls.length, 9)

  await vi.advanceTimersByTimeAsync(60_000)
  const settled = fetch.mock.calls.length
  view.board.wake(false)
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(fetch.mock.calls.length, settled + 1)

  page.hidden = true
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  view.board.wake(true, 2)
  await vi.advanceTimersByTimeAsync(2000)
  assert.equal(fetch.mock.calls.length, settled + 1)
  page.hidden = false
  view.board.wake(true)
  await vi.advanceTimersByTimeAsync(0)
  assert.equal(fetch.mock.calls.length, settled + 2)
  await view.board.stop()
})

test("a board without live updates, or whose fetches fail, keeps asking every 3 seconds", async () => {
  vi.useFakeTimers()
  const snapshot = { snapshot: { elements: [{ id: "first", version: 1, versionNonce: 10, index: "a0" }] } }
  const offline = vi.fn(async () => structuredClone(snapshot))
  const quietBoard = pollingBoard(offline, {})
  const failing = vi.fn(async () => Promise.reject(new Error("offline")))
  const failingBoard = pollingBoard(failing, { props: { live: true }, report: () => {} })
  await vi.advanceTimersByTimeAsync(60_000)
  assert.equal(offline.mock.calls.length, 20)
  assert.equal(failing.mock.calls.length, 20)
  await quietBoard.board.stop()
  await failingBoard.board.stop()
})

test("a live board skips the notice of its own save and joins a burst of notices into one fetch now and one 3 seconds later", async () => {
  vi.useFakeTimers()
  const fetch = vi.fn(async (_url, options) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    if (options?.method === "POST") return { updatedAt: 111 }
    return { snapshot: { elements: [{ id: "first", version: 1, versionNonce: 10, index: "a0" }] } }
  })
  const view = pollingBoard(fetch, { props: { live: true }, canEdit: true, report: () => {} })
  view.board.onChange([{ id: "drawn", version: 1, versionNonce: 30, index: "a1" }])
  await vi.advanceTimersByTimeAsync(800)
  view.board.wake(true, 111)
  await vi.advanceTimersByTimeAsync(2000)
  assert.equal(fetch.mock.calls.length - gets(fetch), 1)
  assert.equal(gets(fetch), 0)

  for (let at = 200; at < 210; at++) {
    view.board.wake(true, at)
    await vi.advanceTimersByTimeAsync(50)
  }
  await vi.advanceTimersByTimeAsync(2000)
  assert.equal(gets(fetch), 1)
  await vi.advanceTimersByTimeAsync(2000)
  assert.equal(gets(fetch), 2)
  await view.board.stop()
})

test("twenty notices during a blocked refresh leave the next save ahead of one follow-up", async () => {
  vi.useFakeTimers()
  const blocked = Promise.withResolvers()
  const requests = []
  const fetch = async (_url, options) => {
    requests.push(options.method ?? "GET")
    if (options.method === "POST") return { updatedAt: 100 }
    await blocked.promise
    return { snapshot: { elements: [] } }
  }
  const view = pollingBoard(fetch, { props: { live: true }, canEdit: true })
  view.board.wake(true)
  await vi.advanceTimersByTimeAsync(0)
  for (let at = 1; at <= 20; at++) view.board.wake(true, at)
  view.board.onChange([{ id: "drawn", version: 1, versionNonce: 30, index: "a1" }])
  await vi.advanceTimersByTimeAsync(5000)
  assert.deepEqual(requests, ["GET"])
  blocked.resolve()
  await vi.advanceTimersByTimeAsync(2999)
  assert.deepEqual(requests, ["GET", "POST"])
  await vi.advanceTimersByTimeAsync(1)
  assert.deepEqual(requests, ["GET", "POST", "GET"])
  await view.board.stop()
})
