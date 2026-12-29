import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { computed, effectScope, getCurrentScope, onScopeDispose, ref, shallowRef, toRaw, watch } from "vue"
import { createMemoryHistory, createRouter } from "vue-router"
import { currentFolderMove, readDropDetail, useFolderReview, warmDrop } from "../../app/composables/useFolderReview.ts"
import { useViewerKey } from "../../app/composables/useViewerKey.ts"
import { keys } from "../../app/utils/keys.ts"
import {
  clearPrefetched,
  invalidatePrefetchedFolder,
  carryPrefetched,
  duringSessionChange,
  holdPrefetched,
  prefetch,
  prefetchedData,
  prefetchedDropKey,
  prefetchedOptions,
  prefetchedSession,
  takePrefetched,
} from "../../app/utils/prefetched.ts"

beforeEach(() => vi.stubGlobal("toRaw", toRaw))

afterEach(() => {
  clearPrefetched()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const app = { isHydrating: false, payload: { data: {} }, _asyncData: {} }
const initial = { cause: "initial" }

function mockViewer(fetch) {
  vi.stubGlobal("navigator", { onLine: true, connection: { saveData: true } })
  for (const [name, value] of Object.entries({
    computed,
    getCurrentScope,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    holdPrefetched,
    prefetchedSession,
    useNuxtApp: () => app,
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)
  vi.stubGlobal("useNotify", () => ({}))
  vi.stubGlobal("useState", (_key, init) => ref(init()))
  vi.stubGlobal("onMounted", () => {})
  vi.stubGlobal("useDocumentVisibility", () => ref("visible"))
  vi.stubGlobal("useIntervalFn", () => {})
  vi.stubGlobal("useRouter", () => createRouter({ history: createMemoryHistory(), routes: [] }))
}

test("prefetching an HTML drop warms the runtime and only prototypes load the picker", async () => {
  const runtime = vi.fn(() => vi.importActual("../../shared/plan-runtime.ts"))
  vi.doMock("../../shared/plan-runtime.ts", runtime)
  const prototype = '<section data-variant="One">Screen</section>'
  const next = { kind: "html", content: "<p>Plain page</p>" }
  vi.stubGlobal("$fetch", async () => next)
  try {
    assert.equal(await readDropDetail("a", undefined, undefined, "low"), next)
    await vi.dynamicImportSettled()
    assert.equal(runtime.mock.calls.length, 1)
    const { awaitsPicker } = await import("../../shared/plan-runtime.ts")
    assert.equal(awaitsPicker(prototype), true)
    next.content = prototype
    await readDropDetail("b", undefined, "folder", "auto")
    await vi.dynamicImportSettled()
    assert.equal(awaitsPicker(prototype), false)
  } finally {
    vi.doUnmock("../../shared/plan-runtime.ts")
  }
})

test("only folder steps reuse the viewer, and same-version detail writes keep its key", async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/drops/:id", component: {} }] })
  await router.push("/drops/a")
  mockViewer(async () => ({}))
  for (const [name, value] of Object.entries({
    currentFolderMove,
    keys,
    prefetch,
    prefetchedDropKey,
    useRouter: () => router,
  }))
    vi.stubGlobal(name, value)

  const items = ["a", "b"].map((id) => ({ id, link: id, slug: id, linked: id === "b" }))
  const detail = (at, version = 1) => ({
    id: items[at].id,
    kind: "markdown",
    version,
    folderReview: { folder: { id: "f" }, at, items },
  })
  const drop = shallowRef(detail(0))
  const scope = effectScope()
  try {
    const key = scope.run(() => useViewerKey(() => drop.value))
    const viewer = scope.run(() => useFolderReview(drop, { publicView: false, available: () => true }))
    const firstKey = key.value
    await router.push("/drops/b?in=f")
    drop.value = detail(1)
    assert.notEqual(key.value, firstKey, "a direct sibling link remounts")
    await router.push("/drops/a")
    drop.value = detail(0)
    const initialKey = key.value
    assert.equal(viewer.step(1), true)
    await vi.waitFor(() => assert.equal(router.currentRoute.value.fullPath, "/drops/b?in=f"))
    drop.value = detail(1)
    assert.equal(key.value, initialKey, "folder step keeps the toolbar")

    drop.value = { ...drop.value, title: "Bravo updated" }
    assert.equal(key.value, initialKey, "same-version detail write keeps the toolbar")

    await router.push("/drops/a")
    drop.value = detail(0)
    assert.notEqual(key.value, initialKey, "a direct link back to the original item remounts")
  } finally {
    scope.stop()
  }
})

test.each([false, true])(
  "a newer move survives a viewer remount unless navigation leaves the folder (%s)",
  async (leave) => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:path(.*)*", component: {} }] })
    const openingB = Promise.withResolvers()
    const arrivalB = Promise.withResolvers()
    const responseC = Promise.withResolvers()
    router.beforeEach(async (to) => {
      if (to.path !== "/drops/b") return
      openingB.resolve()
      await arrivalB.promise
    })
    await router.push("/drops/a")
    mockViewer(async (url) => (url === "/api/drops/c" ? responseC.promise : {}))
    for (const [name, value] of Object.entries({ keys, prefetch, prefetchedDropKey, useRouter: () => router }))
      vi.stubGlobal(name, value)

    const items = ["a", "b", "c"].map((id) => ({ id, link: id, slug: id }))
    const mount = (at) => {
      const scope = effectScope()
      const viewer = scope.run(() =>
        useFolderReview(ref({ id: items[at].id, folderReview: { folder: { id: "f" }, at, items } }), {
          publicView: false,
          available: () => true,
        }),
      )
      return { scope, viewer }
    }
    const first = mount(0)
    let second
    try {
      assert.equal(first.viewer.press("j", false), true)
      await openingB.promise
      assert.equal(first.viewer.press("j", false), true)
      arrivalB.resolve()
      await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/drops/b"))
      first.scope.stop()
      second = mount(1)
      if (leave) await router.push("/drops")
      responseC.resolve({})
      if (leave) {
        await new Promise(setImmediate)
        assert.equal(router.currentRoute.value.path, "/drops")
      } else {
        await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/drops/c"), { timeout: 500 })
      }
    } finally {
      first.scope.stop()
      second?.scope.stop()
      arrivalB.resolve()
      responseC.resolve({})
    }
  },
)

test("Inbox preloads a queued version and its comments without replacing the latest drop", async () => {
  const fetch = vi.fn(async (url) => ({ url }))
  mockViewer(fetch)
  vi.stubGlobal("navigator", { onLine: true })
  for (const [name, value] of Object.entries({ keys, prefetch, prefetchedDropKey })) vi.stubGlobal(name, value)
  warmDrop({ id: "queued" }, { version: 3 })
  await new Promise(setImmediate)
  assert.deepEqual(fetch.mock.calls, [
    ["/api/drops/queued", { query: { prefetch: 1, in: undefined, v: 3 }, priority: "auto" }],
    ["/api/drops/queued/comments", { query: { v: 3 }, priority: "auto" }],
  ])
  const direct = prefetchedData(undefined, prefetchedDropKey)
  assert.equal(direct(keys.drop("queued"), app, initial), undefined)
  assert.deepEqual(direct(keys.drop("queued", 3), app, initial), { url: "/api/drops/queued" })
})

test("an Inbox refresh renews warmed details and comments before expiry", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  let revision = 1
  const fetch = vi.fn(async () => ({ revision }))
  mockViewer(fetch)
  vi.stubGlobal("navigator", { onLine: true })
  for (const [name, value] of Object.entries({ keys, prefetch, prefetchedDropKey })) vi.stubGlobal(name, value)
  const item = { id: "queued" }
  warmDrop(item, { version: 3 })
  await new Promise(setImmediate)
  vi.setSystemTime(Date.now() + 59_000)
  revision = 2
  warmDrop(item, { version: 3, renew: true })
  await new Promise(setImmediate)
  assert.equal(fetch.mock.calls.length, 2, "moving between nearby cards reuses fresh details and comments")
  vi.setSystemTime(Date.now() + 2_000)
  warmDrop(item, { version: 3, renew: true })
  await new Promise(setImmediate)
  assert.equal(fetch.mock.calls.length, 4)
  assert.deepEqual(await takePrefetched(prefetchedDropKey(keys.drop(item.id, 3))), { revision: 2 })
  assert.deepEqual(await takePrefetched(keys.comments(item.id, 3)), { revision: 2 })
})

test("an open folder item fetches its neighbours ahead, and each one is served once", async () => {
  const fetch = vi.fn(async (url) => ({ url }))
  mockViewer(fetch)
  let mounted
  for (const [name, value] of Object.entries({
    keys,
    prefetch,
    prefetchedDropKey,
    onMounted: (run) => (mounted = run),
  }))
    vi.stubGlobal(name, value)
  const item = (id, more = {}) => ({ id, link: `l-${id}`, slug: id, approved: false, pr: false, ...more })
  const drop = shallowRef({
    id: "b",
    folderReview: { folder: { id: "f" }, at: 1, items: [item("a"), item("b"), item("c", { linked: true })] },
  })
  const scope = effectScope()
  try {
    scope.run(() =>
      useFolderReview(drop, {
        publicView: true,
        available: () => true,
        canApprove: () => true,
        approvalNotices: ref(0),
      }),
    )
    mounted()
    await new Promise(setImmediate)
    assert.deepEqual(fetch.mock.calls, [
      ["/api/links/l-c", { priority: "auto" }],
      ["/api/drops/c", { query: { prefetch: 1, in: "f" }, priority: "auto" }],
      ["/api/drops/c/comments", { priority: "auto" }],
      ["/api/links/l-a", { priority: "auto" }],
      ["/api/drops/a", { query: { prefetch: 1, in: undefined }, priority: "auto" }],
      ["/api/drops/a/comments", { priority: "auto" }],
    ])
    let hits = 0
    const linked = prefetchedData(
      () => hits++,
      (key) => prefetchedDropKey(key, "f"),
    )
    const direct = prefetchedData(undefined, prefetchedDropKey)
    assert.equal(linked(keys.drop("c"), app, { cause: "refresh:manual" }), undefined)
    assert.equal(direct(keys.drop("c"), app, initial), undefined)
    assert.deepEqual(linked(keys.drop("c"), app, initial), { url: "/api/drops/c" })
    assert.equal(linked(keys.drop("c"), app, initial), undefined)
    assert.deepEqual(direct(keys.drop("a"), app, initial), { url: "/api/drops/a" })
    assert.equal(hits, 1)
  } finally {
    scope.stop()
  }
})

test.each(["hydrated", "fetched", "saved"])("reuses %s data until its deadline", async (source) => {
  vi.useFakeTimers({ toFake: ["Date"] })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:path(.*)*", component: {} }] })
  await router.push("/d/l-b/b")
  const responses = new Map()
  const fetch = vi.fn(async (url) => responses.get(url) ?? { url })
  mockViewer(fetch)
  for (const [name, value] of Object.entries({ keys, prefetch, prefetchedDropKey, useRouter: () => router }))
    vi.stubGlobal(name, value)
  const items = ["a", "b", "c"].map((id) => ({ id, link: `l-${id}`, slug: id }))
  const detail = (at) => ({ id: items[at].id, folderReview: { folder: { id: "f" }, at, items } })
  const drop = shallowRef(detail(1))
  const shown = { drop: detail(1), comments: [{ id: "note" }], link: { id: "b", link: "l-b" } }
  const [detailKey, commentsKey, linkKey] = [keys.drop("b"), keys.comments("b"), keys.dropLink("l-b")]
  const read = prefetchedData()
  const readDrop = prefetchedData(undefined, prefetchedDropKey)
  const hydrating = {
    isHydrating: true,
    payload: { data: { [detailKey]: shown.drop, [commentsKey]: shown.comments, [linkKey]: shown.link } },
  }
  const load = (key, data, cacheKey) => {
    const options = prefetchedOptions(() => key, undefined, cacheKey)
    return source === "hydrated"
      ? options.getCachedData(key, hydrating, initial)
      : options.middleware[0](async () => data, { signal: new AbortController().signal })
  }
  app._asyncData = {
    [detailKey]: { data: shallowRef(await load(detailKey, shown.drop, prefetchedDropKey)) },
    [commentsKey]: { data: shallowRef(await load(commentsKey, shown.comments)) },
    [linkKey]: { data: shallowRef(await load(linkKey, shown.link)) },
  }
  if (source === "saved") {
    vi.advanceTimersByTime(30_000)
    shown.drop = carryPrefetched(shown.drop, { ...shown.drop, decisions: [{ id: "choice", pick: "saved" }] })
    app._asyncData[detailKey].data.value = shown.drop
    drop.value = shown.drop
  }
  const scope = effectScope()
  try {
    const viewer = scope.run(() => useFolderReview(drop, { publicView: true, available: () => true }))
    assert.equal(viewer.press("j", false), true)
    await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/d/l-c/c"))
    drop.value = detail(2)
    await new Promise(setImmediate)
    vi.advanceTimersByTime(source === "saved" ? 30_000 : 60_000)
    fetch.mockClear()
    assert.equal(viewer.press("k", false), true)
    await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/d/l-b/b"))
    assert.ok(!fetch.mock.calls.some(([url]) => url.includes("/b") || url.includes("l-b")), "nothing of B is fetched")
    assert.equal(readDrop(detailKey, app, initial), shown.drop)
    assert.equal(read(commentsKey, app, initial), shown.comments)
    assert.equal(read(linkKey, app, initial), shown.link)
    drop.value = shown.drop
    await new Promise(setImmediate)
    vi.advanceTimersByTime(30_000)
    assert.equal(viewer.press("j", false), true)
    await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/d/l-c/c"))
    drop.value = detail(2)
    await new Promise(setImmediate)

    vi.advanceTimersByTime(30_000)
    const updatedDrop = { ...shown.drop, version: 2 }
    const updatedLink = { ...shown.link, version: 2 }
    const updatedComments = [{ id: "new-note" }]
    responses.set("/api/drops/b", updatedDrop)
    responses.set("/api/drops/b/comments", updatedComments)
    responses.set("/api/links/l-b", updatedLink)
    assert.equal(viewer.press("k", false), true)
    await vi.waitFor(() => assert.equal(router.currentRoute.value.path, "/d/l-b/b"))
    assert.equal(readDrop(detailKey, app, initial), updatedDrop)
    assert.equal(read(commentsKey, app, initial), updatedComments)
    assert.equal(read(linkKey, app, initial), updatedLink)
  } finally {
    scope.stop()
    app._asyncData = {}
  }
})

test("a session change discards settled and late responses without overwriting the new session's data", async () => {
  const pending = Promise.withResolvers()
  const change = Promise.withResolvers()
  const read = prefetchedData()
  await prefetch("settled", async () => "old account")
  const old = prefetch("pending", () => pending.promise)
  const switching = duringSessionChange(() => change.promise)
  const load = vi.fn(async () => "during sign-out")
  await prefetch("settled", load)
  assert.equal(load.mock.calls.length, 0)
  assert.equal(read("settled", app, initial), undefined)
  change.resolve()
  await switching
  await prefetch("pending", async () => "new account")
  pending.resolve("old account")
  await old
  assert.equal(read("pending", app, initial), "new account")
})

test("a prefetch of a key still loading waits for that request instead of sending another", async () => {
  const pending = Promise.withResolvers()
  const first = prefetch("drop", () => pending.promise)
  const again = vi.fn(async () => "second")
  const waiting = prefetch("drop", again)
  pending.resolve("first")
  await waiting
  assert.equal(again.mock.calls.length, 0)
  assert.equal(prefetchedData()("drop", app, initial), "first")
  await first
})

test("new prefetches evict expired entries and bound retained data", async () => {
  vi.useFakeTimers()
  await prefetch("unused", async () => ({ large: "document" }))
  vi.advanceTimersByTime(120_000)
  await prefetch("new", async () => "new")
  vi.setSystemTime(Date.now() - 120_000)
  const read = prefetchedData()
  assert.equal(read("unused", app, initial), undefined)
  for (let index = 0; index < 24; index++) await prefetch(`drop:${index}`, async () => index)
  assert.equal(read("new", app, initial), undefined)
  assert.equal(read("drop:23", app, initial), 23)
})

test("a neighbour still open after a minute is fetched again, and the old copy serves until the new one lands", async () => {
  vi.useFakeTimers()
  const read = prefetchedData()
  await prefetch("drop", async () => "first")
  const young = vi.fn(async () => "early")
  await prefetch("drop", young, true)
  assert.equal(young.mock.calls.length, 0)
  vi.advanceTimersByTime(70_000)
  const next = Promise.withResolvers()
  const renewing = prefetch("drop", () => next.promise, true)
  const twice = vi.fn(async () => "twice")
  await prefetch("drop", twice, true)
  assert.equal(twice.mock.calls.length, 0)
  next.resolve("second")
  await renewing
  vi.advanceTimersByTime(100_000)
  assert.equal(read("drop", app, initial), "second")
})

test.each([0, 150_000])("an image neighbour's file is warm after %d ms in a visible tab", async (elapsed) => {
  vi.useFakeTimers()
  const fetch = vi.fn(async (url) => (url === "/api/drops/b" ? { kind: "image", url: "/files/b.png" } : url))
  mockViewer(fetch)
  let mounted
  for (const [name, value] of Object.entries({
    keys,
    prefetch,
    prefetchedDropKey,
    onMounted: (run) => (mounted = run),
    useIntervalFn: (run, interval) => {
      let timer
      const pause = () => (timer = void clearInterval(timer))
      onScopeDispose(pause)
      return { resume: () => (timer ??= setInterval(run, interval)), pause }
    },
  }))
    vi.stubGlobal(name, value)
  const item = (id) => ({ id, link: id, slug: id })
  const drop = shallowRef({ id: "a", folderReview: { folder: { id: "f" }, at: 0, items: [item("a"), item("b")] } })
  const scope = effectScope()
  try {
    scope.run(() => useFolderReview(drop, { publicView: false, available: () => true }))
    mounted()
    await vi.advanceTimersByTimeAsync(elapsed)
    assert.deepEqual(prefetchedData(undefined, prefetchedDropKey)(keys.drop("b"), app, initial), {
      kind: "image",
      url: "/files/b.png",
    })
    assert.equal(await takePrefetched(keys.image("/files/b.png")), "/files/b.png")
    assert.deepEqual(fetch.mock.calls.at(-1), ["/files/b.png", { responseType: "blob", priority: "auto" }])
    assert.equal(fetch.mock.calls.filter(([url]) => url === "/files/b.png").length, elapsed ? 2 : 1)
    assert.equal(await takePrefetched(keys.image("/files/b.png")), undefined)
  } finally {
    scope.stop()
  }
})

test("a folder rendered on the server starts no renewal timer", async () => {
  vi.useFakeTimers()
  mockViewer(vi.fn(async () => ({})))
  vi.stubGlobal("navigator", undefined)
  let timer
  for (const [name, value] of Object.entries({
    keys,
    prefetch,
    prefetchedDropKey,
    useIntervalFn: (run, interval) => ({
      resume: () => (timer ??= setInterval(run, interval)),
      pause: () => (timer = void clearInterval(timer)),
    }),
  }))
    vi.stubGlobal(name, value)
  const item = (id) => ({ id, link: id, slug: id })
  const drop = shallowRef({ id: "a", folderReview: { folder: { id: "f" }, at: 0, items: [item("a"), item("b")] } })
  const scope = effectScope()
  try {
    scope.run(() => useFolderReview(drop, { publicView: false, available: () => true }))
    await vi.advanceTimersByTimeAsync(90_000)
    assert.equal(timer, undefined)
  } finally {
    clearInterval(timer)
    scope.stop()
  }
})

test("creating a drop expires sibling tabs only in its folder", async () => {
  const sibling = prefetchedDropKey(keys.drop("b"))
  const linked = prefetchedDropKey(keys.drop("c"), "folder")
  const other = prefetchedDropKey(keys.drop("d"))
  for (const key of [sibling, linked, other]) {
    const id = key === other ? "other" : "folder"
    await prefetch(key, async () => ({ folderReview: { folder: { id } } }))
  }
  invalidatePrefetchedFolder("folder")
  assert.equal(await takePrefetched(sibling), undefined)
  assert.equal(await takePrefetched(linked), undefined)
  assert.ok(await takePrefetched(other))
})
