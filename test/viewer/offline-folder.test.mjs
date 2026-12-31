import { useTimeoutFn } from "@vueuse/core"
import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { computed, effectScope, getCurrentScope, onScopeDispose, ref, shallowRef, toRaw, watch } from "vue"
import { createMemoryHistory, createRouter } from "vue-router"
import { imagePaths } from "../../app/composables/useAttachmentData.ts"
import { useFolderReview, warmDrop } from "../../app/composables/useFolderReview.ts"
import { useWarmRows } from "../../app/composables/useWarmRows.ts"
import { keys } from "../../app/utils/keys.ts"
import {
  clearPrefetched,
  duringSessionChange,
  holdPrefetched,
  prefetch,
  prefetchedDropKey,
  prefetchedOptions,
  prefetchedSession,
  readKept,
  takePrefetched,
} from "../../app/utils/prefetched.ts"

const network = { onLine: true }
beforeEach(() => {
  network.onLine = true
  vi.stubGlobal("toRaw", toRaw)
  vi.stubGlobal("navigator", network)
})

afterEach(() => {
  clearPrefetched()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const lost = () => Object.assign(new Error("fetch failed"), { status: undefined })
const answered = (status) => Object.assign(new Error("refused"), { status })
const read = (key, next, signal = new AbortController().signal) =>
  prefetchedOptions(() => key).middleware[0](next, { signal })

class Row {
  dataset = { id: "a" }
  closest() {
    return this
  }
}

test("leaving the list cancels the 80 ms hover warm-up", () => {
  vi.useFakeTimers()
  vi.stubGlobal("Element", Row)
  vi.stubGlobal("useTimeoutFn", useTimeoutFn)
  const warm = vi.fn()
  const rows = useWarmRows(warm)
  const over = { target: new Row(), pointerType: "mouse" }

  rows.pointerover(over)
  vi.advanceTimersByTime(79)
  rows.pointerleave()
  vi.advanceTimersByTime(1)
  assert.equal(warm.mock.calls.length, 0)
  rows.pointerover(over)
  vi.advanceTimersByTime(80)
  assert.deepEqual(warm.mock.calls, [["a"]])
})

test("holding an arrow warms the first step and the row at release", () => {
  vi.useFakeTimers()
  vi.stubGlobal("Element", Row)
  vi.stubGlobal("useTimeoutFn", useTimeoutFn)
  const warm = vi.fn()
  const rows = useWarmRows(warm)
  function step(id, repeat) {
    const target = new Row()
    target.dataset.id = id
    target.focus = () => rows.focusin({ target })
    rows.focus({ repeat }, target)
    return target
  }

  step("a", false)
  step("b", true)
  vi.advanceTimersByTime(35)
  const target = step("c", true)
  rows.pointerleave()
  assert.deepEqual(warm.mock.calls, [["a"]])
  rows.keyup({ target, key: "ArrowDown" })
  assert.deepEqual(warm.mock.calls, [["a"], ["c"]])
  vi.advanceTimersByTime(80)
  assert.equal(warm.mock.calls.length, 2)

  step("d", true)
  vi.advanceTimersByTime(80)
  assert.deepEqual(warm.mock.calls.at(-1), ["d"])
  step("e", true)
  rows.pointerdown({ target })
  vi.advanceTimersByTime(80)
  assert.deepEqual(warm.mock.calls, [["a"], ["c"], ["d"], ["c"]])
})

test.each([false, true])("a quick row press joins the warm reads (failed warm-up: %s)", async (fail) => {
  const detail = { id: "a", title: "A" }
  const comments = [{ id: "note" }]
  const response = Promise.withResolvers()
  const fetch = vi.fn(async (url, options) => {
    if (options?.priority === "auto") await response.promise
    return url.endsWith("/comments") ? comments : detail
  })
  for (const [name, value] of Object.entries({
    keys,
    prefetch,
    prefetchedDropKey,
    prefetchedSession,
    $fetch: fetch,
    Element: Row,
    useTimeoutFn,
  }))
    vi.stubGlobal(name, value)
  useWarmRows((id) => warmDrop({ id, link: id })).pointerdown({ target: new Row() })

  const detailHit = vi.fn()
  const commentsHit = vi.fn()
  const open = (key, url, onHit, cacheKey) => {
    const viewer = prefetchedOptions(() => key, onHit, cacheKey)
    assert.equal(viewer.getCachedData(key, { isHydrating: false }, { cause: "initial" }), undefined)
    return viewer.middleware[0](() => fetch(url), { signal: new AbortController().signal })
  }
  const opening = Promise.all([
    open(keys.drop("a"), "/api/drops/a", detailHit, prefetchedDropKey),
    open(keys.comments("a"), "/api/drops/a/comments", commentsHit),
  ])
  if (fail) response.reject(lost())
  else response.resolve()

  assert.deepEqual(await opening, [detail, comments])
  assert.equal(fetch.mock.calls.length, fail ? 4 : 2)
  assert.deepEqual(detailHit.mock.calls, fail ? [] : [[detail]])
  assert.deepEqual(commentsHit.mock.calls, fail ? [] : [[comments]])
})

test("a request no server answers gets the last copy, past FRESH too, and never as fresh data", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  assert.deepEqual(await read("drop:a", async () => ({ v: 1 })), { v: 1 })
  assert.deepEqual(await read("drop:a", async () => ({ v: 2 })), { v: 2 })
  vi.advanceTimersByTime(10 * 60_000)
  const copy = await read("drop:a", async () => Promise.reject(lost()))
  assert.deepEqual(copy, { v: 2 })
  holdPrefetched("drop:a", copy)
  assert.equal(await takePrefetched("drop:a"), undefined)

  network.onLine = false
  assert.deepEqual(await read("drop:a", async () => Promise.reject(answered(503))), { v: 2 })
  await assert.rejects(
    read("drop:b", async () => Promise.reject(lost())),
    /fetch failed/,
  )
})

test("online, an answer with a status or an aborted request is not covered by the copy", async () => {
  await read("drop:a", async () => ({ v: 1 }))
  await assert.rejects(
    read("drop:a", async () => Promise.reject(answered(404))),
    /refused/,
  )
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(
    read("drop:a", async () => Promise.reject(lost()), abort.signal),
    /fetch failed/,
  )
})

test("an answered refusal drops the offline copy of an image too", async () => {
  const image = { size: 3, arrayBuffer: async () => new ArrayBuffer(3) }
  await readKept(keys.image("a.png"), async () => image)
  await assert.rejects(
    readKept(keys.image("a.png"), () => Promise.reject(answered(404))),
    /refused/,
  )
  network.onLine = false
  await assert.rejects(
    readKept(keys.image("a.png"), () => Promise.reject(lost())),
    /fetch failed/,
  )
})

test("a session change drops every copy", async () => {
  await readKept("drop:a", async () => ({ v: 1 }))
  await prefetch("comments:a", async () => ["note"])
  const pending = Promise.withResolvers()
  const stale = readKept("drop:b", () => pending.promise)
  const unfetched = Promise.withResolvers()
  const oldRead = read("drop:a", () => unfetched.promise)
  const oldRejection = assert.rejects(oldRead, /fetch failed/)
  await duringSessionChange(() => {})
  pending.resolve({ v: 2 })
  await stale
  const missing = () => Promise.reject(lost())
  network.onLine = false
  await assert.rejects(readKept("drop:a", missing), /fetch failed/)
  await assert.rejects(readKept("drop:b", missing), /fetch failed/)
  await assert.rejects(read("comments:a", missing), /fetch failed/)
  await read("drop:a", async () => ({ v: 3 }))
  unfetched.reject(lost())
  await oldRejection
})

function mountFolder(folder, items, at, fetch, publicView = false) {
  for (const [name, value] of Object.entries({
    computed,
    getCurrentScope,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    keys,
    prefetch,
    prefetchedDropKey,
    prefetchedSession,
    holdPrefetched,
    readKept,
    imagePaths,
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)
  const app = { isHydrating: false, payload: { data: {} }, _asyncData: {} }
  vi.stubGlobal("useNuxtApp", () => app)
  vi.stubGlobal("useDocumentVisibility", () => ref("visible"))
  vi.stubGlobal("useIntervalFn", () => {})
  vi.stubGlobal("useRouter", () => createRouter({ history: createMemoryHistory(), routes: [] }))
  vi.stubGlobal("location", { host: "drop.test" })
  let mounted
  vi.stubGlobal("onMounted", (run) => (mounted = run))
  const scope = effectScope()
  const drop = shallowRef({ id: items[at].id, folderReview: { folder: { id: folder }, at, items } })
  scope.run(() => useFolderReview(drop, { publicView, available: () => true }))
  mounted()
  return scope
}

const image = "/f/00000000-0000-4000-8000-000000000000.png"

test("an open folder keeps every item for offline reading, nearest first, at low priority, once per pass", async () => {
  const fetch = vi.fn(async (url, options) =>
    options?.responseType === "blob"
      ? `blob ${url}`
      : { url, content: url === "/api/drops/a" ? `![shot](${image})` : "" },
  )
  const items = ["a", "b", "c", "d", "e"].map((id) => ({ id, link: id, slug: id, linked: id === "e" || undefined }))
  const scope = mountFolder("queue", items, 2, fetch)
  try {
    await vi.waitFor(() => assert.ok(fetch.mock.calls.some(([url]) => url === image)))
    const low = fetch.mock.calls.filter(([, options]) => options?.priority === "low").map(([url]) => url)
    assert.deepEqual(
      low.filter((url) => url.startsWith("/api/drops/") && !url.endsWith("/comments")),
      ["/api/drops/c", "/api/drops/b", "/api/drops/d", "/api/drops/a", "/api/drops/e"],
    )
    assert.ok(low.includes("/api/drops/e/comments"))

    network.onLine = false
    const nothing = async () => Promise.reject(lost())
    assert.deepEqual(await read(prefetchedDropKey(keys.drop("e"), "queue"), nothing), {
      url: "/api/drops/e",
      content: "",
    })
    assert.equal(await readKept(keys.image(image), nothing), `blob ${image}`)
  } finally {
    scope.stop()
  }

  const lowCalls = () => fetch.mock.calls.filter(([, options]) => options?.priority === "low").length
  const before = lowCalls()
  network.onLine = true
  mountFolder("queue", items, 3, fetch).stop()
  await new Promise(setImmediate)
  assert.equal(lowCalls(), before)
})

test("an image-heavy public folder stays navigable after the image budget fills", async () => {
  const picture = new Blob([new Uint8Array(4 * 2 ** 20)])
  const items = Array.from({ length: 20 }, (_, index) => ({ id: `drop-${index}`, link: `drop-${index}` }))
  const path = (index) => `/f/00000000-0000-4000-8000-${String(index).padStart(12, "0")}.png`
  const fetch = vi.fn(async (url, options) => {
    if (options.responseType === "blob") return picture
    const index = Number(url.split("drop-")[1])
    return { url, content: Number.isInteger(index) ? `![shot](${path(index)})` : "" }
  })
  const scope = mountFolder("pictures", items, 0, fetch, true)
  try {
    await vi.waitFor(() => assert.ok(fetch.mock.calls.some(([url]) => url === path(19))))
    network.onLine = false
    const missing = () => Promise.reject(lost())
    assert.equal((await read(keys.dropLink("drop-0"), missing)).url, "/api/links/drop-0")
    assert.equal((await read(prefetchedDropKey(keys.drop("drop-0")), missing)).url, "/api/drops/drop-0")
    assert.equal((await read(keys.comments("drop-0"), missing)).url, "/api/drops/drop-0/comments")
    await assert.rejects(readKept(keys.image(path(0)), missing), /fetch failed/)
    assert.equal(await readKept(keys.image(path(19)), missing), picture)
  } finally {
    scope.stop()
  }
})

test("closing a folder stops pending offline work and reopening can finish it", async () => {
  const pending = Promise.withResolvers()
  const items = ["a", "b", "c"].map((id) => ({ id, link: id }))
  const fetch = vi.fn(async (url, options) =>
    url === "/api/drops/a" && options.priority === "low" ? pending.promise : { url },
  )
  const offline = () => fetch.mock.calls.filter(([, options]) => options.priority === "low").map(([url]) => url)
  mountFolder("closed", items, 0, fetch).stop()
  pending.resolve({ content: `![shot](${image})` })
  await new Promise(setImmediate)
  assert.deepEqual(offline(), ["/api/drops/a", "/api/drops/a/comments"])

  const reopened = mountFolder("closed", items, 0, fetch)
  try {
    await new Promise(setImmediate)
    assert.ok(offline().includes("/api/drops/c/comments"))
    assert.ok(offline().includes(image))
  } finally {
    reopened.stop()
  }
})

test("moving to another viewer in the same folder continues the original offline pass", async () => {
  const pending = Promise.withResolvers()
  const items = ["a", "b", "c"].map((id) => ({ id, link: id }))
  const fetch = vi.fn(async (url, options) =>
    url === "/api/drops/a" && options.priority === "low" ? pending.promise : { url },
  )
  mountFolder("moving", items, 0, fetch).stop()
  const next = mountFolder("moving", items, 1, fetch)
  try {
    pending.resolve({})
    await new Promise(setImmediate)
    const offline = fetch.mock.calls.filter(([, options]) => options.priority === "low")
    assert.equal(offline.length, 6)
    assert.equal(offline.at(-1)[0], "/api/drops/c/comments")
  } finally {
    next.stop()
  }
})

test("a pass cannot start new requests after a session change", async () => {
  const pending = Promise.withResolvers()
  const fetch = vi.fn(async (url, options) =>
    url === "/api/drops/a" && options.priority === "low" ? pending.promise : { url },
  )
  const items = ["a", "b", "c"].map((id) => ({ id, link: id }))
  const scope = mountFolder("old-session", items, 0, fetch)
  try {
    const lowCalls = () => fetch.mock.calls.filter(([, options]) => options?.priority === "low").map(([url]) => url)
    assert.deepEqual(lowCalls(), ["/api/drops/a", "/api/drops/a/comments"])
    await duringSessionChange(() => {})
    pending.resolve({ content: `![shot](${image})` })
    await new Promise(setImmediate)
    assert.deepEqual(lowCalls(), ["/api/drops/a", "/api/drops/a/comments"])
  } finally {
    scope.stop()
  }
})

test("the pass retains navigation data while images wait and continues if an image fails", async () => {
  const picture = Promise.withResolvers()
  const secondImage = image.replace("0000.png", "0001.png")
  const fetch = vi.fn(async (url) => {
    if (url === image) return picture.promise
    if (url === secondImage) return new Blob(["second"])
    const path = url === "/api/drops/a" ? image : url === "/api/drops/c" ? secondImage : undefined
    return { url, content: path ? `![shot](${path})` : "" }
  })
  const items = ["a", "b", "c"].map((id) => ({ id, link: id }))
  const scope = mountFolder("broken-image", items, 0, fetch, true)
  const requested = (path) => fetch.mock.calls.some(([url, options]) => url === path && options.priority === "low")
  try {
    await new Promise(setImmediate)
    assert.ok(requested(image))
    assert.ok(requested("/api/drops/c"))
    assert.ok(!requested(secondImage))
    const missing = () => Promise.reject(lost())
    assert.equal((await read(prefetchedDropKey(keys.drop("a")), missing)).url, "/api/drops/a")
    assert.equal((await read(prefetchedDropKey(keys.drop("c")), missing)).url, "/api/drops/c")
    assert.equal((await read(keys.dropLink("c"), missing)).url, "/api/links/c")
    assert.equal((await read(keys.comments("c"), missing)).url, "/api/drops/c/comments")
    picture.reject(answered(404))
    await vi.waitFor(() => assert.ok(requested(secondImage)))
  } finally {
    picture.resolve(new Blob())
    scope.stop()
  }
})

test("a browser that asks to save data keeps no folder for offline reading", async () => {
  network.connection = { saveData: true }
  const fetch = vi.fn(async (url) => ({ url }))
  const items = ["a", "b", "c"].map((id) => ({ id, link: id, slug: id }))
  const scope = mountFolder("saving", items, 1, fetch)
  await new Promise(setImmediate)
  scope.stop()
  delete network.connection
  assert.equal(fetch.mock.calls.filter(([, options]) => options?.priority === "low").length, 0)
})

test("Inbox can revisit a prepared conversation and an access refusal removes its copy even offline", async () => {
  const key = "inbox-conversation:a"
  const prepared = prefetchedOptions(() => key, undefined, undefined, true)
  const cached = () => prepared.getCachedData(key, { isHydrating: false }, { cause: "initial" })
  const data = { items: [{ body: "saved" }] }
  await prefetch(key, async () => data)
  assert.deepEqual(cached(), data)
  assert.deepEqual(cached(), data)
  network.onLine = false
  await assert.rejects(
    read(key, async () => Promise.reject(answered(403))),
    /refused/,
  )
  assert.equal(cached(), undefined)
  await assert.rejects(
    read(key, async () => Promise.reject(lost())),
    /fetch failed/,
  )
})

test("keepFolder defers via requestIdleCallback, caps at 20 items, and pauses when hidden", async () => {
  const idleQueue = []
  vi.stubGlobal("requestIdleCallback", (cb) => {
    idleQueue.push(cb)
    return idleQueue.length
  })
  vi.stubGlobal("cancelIdleCallback", () => {})
  const visibility = ref("visible")
  const fetch = vi.fn(async (url) => ({ url, content: "" }))
  const items = Array.from({ length: 30 }, (_, index) => ({ id: `d-${index}`, link: `d-${index}` }))
  for (const [name, value] of Object.entries({
    computed,
    getCurrentScope,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    keys,
    prefetch,
    prefetchedDropKey,
    prefetchedSession,
    holdPrefetched,
    readKept,
    imagePaths,
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)
  const app = { isHydrating: false, payload: { data: {} }, _asyncData: {} }
  vi.stubGlobal("useNuxtApp", () => app)
  vi.stubGlobal("useDocumentVisibility", () => visibility)
  vi.stubGlobal("useIntervalFn", () => ({ pause: vi.fn(), resume: vi.fn() }))
  vi.stubGlobal("useRouter", () => createRouter({ history: createMemoryHistory(), routes: [] }))
  vi.stubGlobal("location", { host: "drop.test" })
  let mounted
  vi.stubGlobal("onMounted", (run) => (mounted = run))
  const scope = effectScope()
  const drop = shallowRef({ id: items[0].id, folderReview: { folder: { id: "idle-cap" }, at: 0, items } })
  try {
    scope.run(() => useFolderReview(drop, { publicView: false, available: () => true }))
    mounted()
    const lowDetails = () =>
      fetch.mock.calls
        .filter(([url, options]) => options?.priority === "low" && !url.endsWith("/comments"))
        .map(([url]) => url)
    // Deferred until idle callback fires.
    assert.deepEqual(lowDetails(), [])
    assert.equal(idleQueue.length, 1)
    while (idleQueue.length) {
      const next = idleQueue.shift()
      next()
      await new Promise(setImmediate)
    }
    assert.equal(lowDetails().length, 20, "capped at 20 nearest items instead of 30")
  } finally {
    scope.stop()
  }
})
