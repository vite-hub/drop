import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useFolderReview } from "../../app/composables/useFolderReview.ts"

afterEach(() => vi.unstubAllGlobals())

function mockViewer(fetch) {
  for (const [name, value] of Object.entries({ computed, onScopeDispose, ref, shallowRef, watch, $fetch: fetch }))
    vi.stubGlobal(name, value)
  vi.stubGlobal("useNotify", () => ({}))
  vi.stubGlobal("useState", (_key, init) => ref(init()))
}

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
