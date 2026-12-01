import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, getCurrentScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useFolderReview } from "../../app/composables/useFolderReview.ts"
import { keys } from "../../app/utils/keys.ts"
import {
  clearPrefetched,
  duringSessionChange,
  prefetch,
  prefetchedData,
  prefetchedDropKey,
} from "../../app/utils/prefetched.ts"

afterEach(() => {
  clearPrefetched()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const app = { isHydrating: false, payload: { data: {} } }
const initial = { cause: "initial" }

function mockViewer(fetch) {
  for (const [name, value] of Object.entries({
    computed,
    getCurrentScope,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)
  vi.stubGlobal("useNotify", () => ({}))
  vi.stubGlobal("useState", (_key, init) => ref(init()))
  vi.stubGlobal("onMounted", () => {})
}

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
    await nextTick()
    assert.deepEqual(fetch.mock.calls, [
      ["/api/links/l-c"],
      ["/api/drops/c", { query: { prefetch: 1, in: "f" } }],
      ["/api/drops/c/comments"],
      ["/api/links/l-a"],
      ["/api/drops/a", { query: { prefetch: 1, in: undefined } }],
      ["/api/drops/a/comments"],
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

test("a stale approval offers the latest revision without approving it automatically", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(Object.assign(new Error("New revision"), { status: 409 }))
  mockViewer(fetch)
  const say = vi.fn()
  const fail = vi.fn()
  vi.stubGlobal("useNotify", () => ({ say, fail }))
  const review = { at: 0, items: [{ id: "first", approved: false, pr: true }] }
  const drop = shallowRef({ id: "first", version: 1, folderReview: review })
  const openLatest = vi.fn(() => (drop.value = { ...drop.value, version: 2 }))
  const scope = effectScope()
  try {
    const folder = scope.run(() =>
      useFolderReview(drop, {
        publicView: false,
        available: () => true,
        canApprove: () => true,
        approvalNotices: ref(0),
        openLatest,
      }),
    )
    await folder.toggleApproval()
    assert.equal(folder.current.value.approved, false)
    assert.equal(fail.mock.calls.length, 0)
    assert.equal(openLatest.mock.calls.length, 0)
    const { action } = say.mock.calls[0][1]
    assert.equal(action.label, "Open latest")
    action.onClick()
    assert.equal(drop.value.version, 2)
    assert.deepEqual(fetch.mock.calls, [["/api/drops/first/approval", { method: "PUT", query: { v: 1 } }]])
    await folder.toggleApproval()
    assert.deepEqual(fetch.mock.calls[1], ["/api/drops/first/approval", { method: "PUT", query: { v: 2 } }])
  } finally {
    scope.stop()
  }
})

test("an approval notice updates the badge without replacing the open document, even on a 503", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ approved: true, version: 2 })
    .mockRejectedValueOnce(new Error("503 Service Unavailable"))
    .mockResolvedValueOnce({ approved: false })
  mockViewer(fetch)
  const detail = {
    id: "first",
    version: 1,
    folderReview: { at: 0, items: [{ id: "first", approved: false, pr: true }] },
  }
  const drop = shallowRef(detail)
  const approvalNotices = ref(0)
  const scope = effectScope()
  try {
    const folder = scope.run(() =>
      useFolderReview(drop, { publicView: false, available: () => true, canApprove: () => true, approvalNotices }),
    )
    for (const approved of [true, true, false]) {
      approvalNotices.value++
      await nextTick()
      assert.equal(folder.current.value.approved, approved)
      assert.equal(drop.value, detail)
      assert.equal(drop.value.version, 1)
      assert.equal(detail.folderReview.items[0].approved, false)
    }
    assert.deepEqual(
      fetch.mock.calls.map(([url, options]) => [url, options.method]),
      Array.from({ length: 3 }, () => ["/api/drops/first/refresh", "POST"]),
    )
  } finally {
    scope.stop()
  }
})

for (const timing of ["before", "after"]) {
  test(`pinning ${timing} an approval read resolves preserves the badge and undo`, async () => {
    const read = Promise.withResolvers()
    const fetch = vi.fn().mockReturnValueOnce(read.promise).mockResolvedValueOnce(undefined)
    mockViewer(fetch)
    const drop = shallowRef({
      id: "first",
      version: 1,
      pinned: false,
      folderReview: { at: 0, items: [{ id: "first", approved: false, pr: true }] },
    })
    const approvalNotices = ref(0)
    const scope = effectScope()
    try {
      const folder = scope.run(() =>
        useFolderReview(drop, { publicView: false, available: () => true, canApprove: () => true, approvalNotices }),
      )
      approvalNotices.value++
      await nextTick()
      if (timing === "before") drop.value = { ...drop.value, pinned: true }
      read.resolve({ approved: true })
      await read.promise
      if (timing === "after") drop.value = { ...drop.value, pinned: true }
      assert.equal(folder.current.value.approved, true)
      await folder.toggleApproval()
      assert.equal(folder.current.value.approved, false)
      assert.deepEqual(
        fetch.mock.calls.map(([url, options]) => [url, options.method]),
        [
          ["/api/drops/first/refresh", "POST"],
          ["/api/drops/first/approval", "DELETE"],
        ],
      )
    } finally {
      scope.stop()
    }
  })
}
