import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, shallowRef } from "vue"
import { createMemoryHistory, createRouter } from "vue-router"
import { useViewerKey } from "../../app/composables/useViewerKey.ts"

afterEach(() => vi.unstubAllGlobals())

function viewerKey() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:path(.*)*", component: {} }] })
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("useRouter", () => router)
  vi.stubGlobal("currentFolderMove", () => undefined)
  const drop = shallowRef({ id: "a", kind: "markdown", version: 1 })
  const scope = effectScope()
  const key = scope.run(() => useViewerKey(() => drop.value))
  return { drop, key, scope }
}

test("a newer version of the same drop keeps the viewer mounted", () => {
  const { drop, key, scope } = viewerKey()
  try {
    const first = key.value
    drop.value = { ...drop.value, version: 2 }
    assert.equal(key.value, first, "v2 keeps the key")
    drop.value = { ...drop.value, version: 5 }
    assert.equal(key.value, first, "a jump to v5 keeps the key")
    drop.value = { ...drop.value, title: "Renamed" }
    assert.equal(key.value, first, "a same-version write keeps the key")
  } finally {
    scope.stop()
  }
})

test("another drop, an older version or another kind remounts", () => {
  const { drop, key, scope } = viewerKey()
  try {
    drop.value = { ...drop.value, version: 3 }
    let before = key.value
    drop.value = { ...drop.value, version: 2 }
    assert.notEqual(key.value, before, "opening an older version remounts")

    before = key.value
    drop.value = { ...drop.value, version: 4, kind: "html" }
    assert.notEqual(key.value, before, "a version of another kind remounts")

    before = key.value
    drop.value = { id: "b", kind: "html", version: 4 }
    assert.notEqual(key.value, before, "another drop remounts")
  } finally {
    scope.stop()
  }
})
