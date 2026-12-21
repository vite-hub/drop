import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, getCurrentScope, onScopeDispose, ref } from "vue"
import { useUploads } from "../../app/composables/useUploads.ts"

afterEach(() => vi.unstubAllGlobals())

function startUpload(wide = false) {
  const request = Promise.withResolvers()
  const navigate = vi.fn()
  const enabled = ref(true)
  const selected = ref(null)
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("getCurrentScope", getCurrentScope)
  vi.stubGlobal("onScopeDispose", onScopeDispose)
  vi.stubGlobal("useDropActions", () => ({ upload: () => request.promise }))
  vi.stubGlobal("useFileDialog", () => ({ onChange() {} }))
  vi.stubGlobal("useDropZone", () => ({ isOverDropZone: ref(false) }))
  vi.stubGlobal("navigateTo", navigate)

  const scope = effectScope()
  const view = scope.run(() => useUploads(ref(null), { enabled: () => enabled.value, wide: ref(wide), selected }))
  const uploading = view.uploadFiles([new File(["abc"], "text.txt")])
  async function finish() {
    request.resolve({ id: "new" })
    await uploading
    scope.stop()
    assert.equal(view.uploading.value, 0)
  }
  return { scope, enabled, finish, navigate, selected }
}

test("a completed upload opens its file while the list is visible", async () => {
  const { finish, navigate } = startUpload()
  await finish()
  assert.deepEqual(navigate.mock.calls, [["/drops/new"]])
})

test("leaving the page while uploading prevents a late redirect", async () => {
  const { scope, finish, navigate } = startUpload()
  scope.stop()
  await finish()
  assert.equal(navigate.mock.calls.length, 0)
})

test("switching to Trash while uploading keeps the reader there", async () => {
  const { enabled, finish, navigate } = startUpload()
  enabled.value = false
  await finish()
  assert.equal(navigate.mock.calls.length, 0)
})

test("a late upload leaves the selection in Shared with me alone", async () => {
  const { enabled, selected, finish } = startUpload(true)
  enabled.value = false
  selected.value = "shared"
  await finish()
  assert.equal(selected.value, "shared")
})
