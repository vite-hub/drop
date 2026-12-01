import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useFolderReview } from "../../app/composables/useFolderReview.ts"
import { keys } from "../../app/utils/keys.ts"
import { prefetch, prefetchedData } from "../../app/utils/prefetched.ts"

afterEach(() => vi.unstubAllGlobals())

function mockViewer(fetch) {
  for (const [name, value] of Object.entries({ computed, onScopeDispose, ref, shallowRef, watch, $fetch: fetch }))
    vi.stubGlobal(name, value)
  vi.stubGlobal("useNotify", () => ({}))
  vi.stubGlobal("useState", (_key, init) => ref(init()))
  vi.stubGlobal("onMounted", () => {})
}

test("an open folder item fetches its neighbours ahead, and each one is served once", async () => {
  const fetch = vi.fn(async (url) => ({ url }))
  mockViewer(fetch)
  let mounted
  for (const [name, value] of Object.entries({ keys, prefetch, onMounted: (run) => (mounted = run) }))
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
    assert.deepEqual(
      fetch.mock.calls.map(([url]) => url),
      [
        "/api/links/l-c",
        "/api/drops/c?in=f",
        "/api/drops/c/comments",
        "/api/links/l-a",
        "/api/drops/a",
        "/api/drops/a/comments",
      ],
    )
    const app = { isHydrating: false, payload: { data: {} } }
    let hits = 0
    const read = prefetchedData(() => hits++)
    assert.equal(read(keys.drop("c"), app, { cause: "refresh:manual" }), undefined)
    assert.deepEqual(read(keys.drop("c"), app, { cause: "initial" }), { url: "/api/drops/c?in=f" })
    assert.equal(read(keys.drop("c"), app, { cause: "initial" }), undefined)
    assert.equal(hits, 1)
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
