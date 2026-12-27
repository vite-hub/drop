import assert from "node:assert/strict"
import { useDebounceFn, useEventListener } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, getCurrentScope, onScopeDispose, ref } from "vue"
import { useUploads } from "../../app/composables/useUploads"
import { keys } from "../../app/utils/keys"

vi.stubGlobal("keys", keys)
const { useDropActions } = await import("../../app/composables/useDrops")
vi.unstubAllGlobals()

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(sendFile, folder) {
  vi.useFakeTimers()
  const refresh = vi.fn()
  const selected = ref(null)
  const scope = effectScope()
  const fail = vi.fn()
  const globals = {
    navigator: { onLine: true },
    window: new EventTarget(),
    computed,
    useDebounceFn,
    useEventListener,
    ref,
    getCurrentScope,
    onScopeDispose,
    keys,
    sendFile,
    useDropActions,
    EmbedCheckSchema: {},
    refreshNuxtData: refresh,
    useNotify: () => ({ done: vi.fn(), privateEmbeds: vi.fn(), fail }),
    useState: (_, init) => ref(init()),
    useNuxtData: () => ({ data: ref() }),
    useNuxtApp: vi.fn(),
    useConfirm: vi.fn(),
    useSiteDialog: vi.fn(),
    useFileDialog: () => ({ onChange: vi.fn() }),
    useDropZone: () => ({}),
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  const uploads = scope.run(() => useUploads(ref(null), { selected, wide: ref(true), folder }))
  return { ...uploads, refresh, selected, fail, scope }
}

const files = ["a", "b", "c"].map((name) => new File(["text"], name))
const dashboard = [keys.drops, keys.tree, keys.usage]

test("a dashboard batch refreshes once, including when its last file fails", async () => {
  const sent = []
  const { uploadFiles, refresh, selected, fail, scope } = setup(async (_, form, schema, { onProgress }) => {
    const id = form.get("file").name
    sent.push(id)
    onProgress(0.5)
    if (id === "c") throw new Error("offline")
    return { id, share: "private" }
  })
  await uploadFiles(files)
  await vi.runAllTimersAsync()
  assert.deepEqual(sent, ["a", "b", "c"])
  assert.deepEqual(refresh.mock.calls, [[dashboard]])
  assert.equal(fail.mock.calls.length, 1)
  assert.equal(selected.value, "b")
  scope.stop()
})

test("completed uploads appear while the next file is stalled", async () => {
  const stalled = Promise.withResolvers()
  const { uploadFiles, pending, refresh, selected, scope } = setup(async (_, form) => {
    const id = form.get("file").name
    if (id === "b") await stalled.promise
    return { id, share: "private" }
  })
  const uploading = uploadFiles(files)
  await vi.advanceTimersByTimeAsync(1000)
  assert.deepEqual(refresh.mock.calls, [[dashboard]])
  assert.deepEqual(
    pending.value.map((row) => row.progress),
    [0, null],
  )
  stalled.resolve()
  await uploading
  await vi.runAllTimersAsync()
  assert.deepEqual(refresh.mock.calls, [[dashboard], [dashboard]])
  assert.equal(selected.value, "c")
  scope.stop()
})

test("overlapping batches refresh from the server at each finish", async () => {
  const stalled = Promise.withResolvers()
  const { uploadFiles, refresh, selected, scope } = setup(async (_, form) => {
    const id = form.get("file").name
    if (id === "b") await stalled.promise
    return { id, share: "private" }
  })
  const first = uploadFiles(files.slice(0, 2))
  await vi.advanceTimersByTimeAsync(1)
  await uploadFiles(files.slice(2))
  assert.equal(selected.value, "c")
  assert.deepEqual(refresh.mock.calls, [[dashboard]])
  stalled.resolve()
  await first
  await vi.runAllTimersAsync()
  assert.equal(selected.value, "b")
  assert.deepEqual(refresh.mock.calls, [[dashboard], [dashboard]])
  scope.stop()
})

function folderSetup(sendFile, folder = () => ({ id: "parent", title: "Folder" })) {
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("window", new EventTarget())
  return setup(sendFile, folder)
}

const parentKeys = [...dashboard, keys.folder("parent"), keys.drop("parent")]

test("folder uploads refresh once and select the last success when the final file fails", async () => {
  const { uploadFiles, refresh, selected, fail, scope } = folderSetup(async (_, form) => {
    const id = form.get("file").name
    if (id === "c") throw new Error("failed")
    return { id, share: "private" }
  })
  await uploadFiles(files)
  await vi.runAllTimersAsync()
  assert.deepEqual(refresh.mock.calls, [[parentKeys]])
  assert.equal(selected.value, "b")
  assert.equal(fail.mock.calls.length, 1)
  scope.stop()
})

test("overlapping batches stay in their original folders after navigation", async () => {
  let parent = "parent"
  const sent = []
  const stalled = Promise.withResolvers()
  const { uploadFiles, refresh, selected, scope } = folderSetup(
    async (_, form) => {
      const id = form.get("file").name
      sent.push([id, form.get("folder")])
      if (id === "b") await stalled.promise
      return { id, share: "private" }
    },
    () => ({ id: parent, title: parent }),
  )
  const first = uploadFiles(files)
  await vi.advanceTimersByTimeAsync(1)
  parent = "next"
  await uploadFiles(files.slice(0, 1))
  stalled.resolve()
  await first
  assert.deepEqual(sent, [
    ["a", "parent"],
    ["b", "parent"],
    ["a", "next"],
    ["c", "parent"],
  ])
  assert.deepEqual(refresh.mock.calls, [[[...parentKeys, keys.folder("next"), keys.drop("next")]], [parentKeys]])
  assert.equal(selected.value, "a")
  scope.stop()
})

test("a deferred folder refresh interrupted offline retries on reconnect", async () => {
  const stalled = Promise.withResolvers()
  const { uploadFiles, refresh, scope } = folderSetup(async (_, form) => {
    const id = form.get("file").name
    if (id === "a") return { id, share: "private" }
    await stalled.promise
    throw new Error("offline")
  })
  refresh.mockImplementationOnce(() => {
    navigator.onLine = false
    window.dispatchEvent(new Event("offline"))
  })
  const uploading = uploadFiles(files.slice(0, 2))
  await vi.advanceTimersByTimeAsync(1000)
  stalled.resolve()
  await uploading
  navigator.onLine = true
  window.dispatchEvent(new Event("online"))
  await vi.runAllTimersAsync()
  assert.deepEqual(
    refresh.mock.calls.filter(([list]) => list.includes(keys.tree)),
    [[parentKeys], [parentKeys]],
  )
  scope.stop()
})

for (const delay of [0, 1000]) {
  test(`dashboard reloads once on reconnect after a failure delayed by ${delay} ms`, async () => {
    const stalled = Promise.withResolvers()
    const { uploadFiles, refresh, selected, scope } = setup(async (_, form) => {
      const id = form.get("file").name
      if (id === "a") return { id, share: "private" }
      navigator.onLine = false
      await stalled.promise
      throw new Error("offline")
    })
    const uploading = uploadFiles(files)
    await vi.advanceTimersByTimeAsync(delay)
    stalled.resolve()
    await uploading
    await vi.runAllTimersAsync()
    assert.equal(selected.value, "a")
    assert.equal(
      refresh.mock.calls.some(([list]) => list.includes(keys.drops)),
      false,
    )
    refresh.mockClear()
    navigator.onLine = true
    window.dispatchEvent(new Event("online"))
    window.dispatchEvent(new Event("online"))
    assert.deepEqual(refresh.mock.calls, [[dashboard]])
    scope.stop()
  })
}

test("overlapping refreshes recover once when the connection returns before they settle", async () => {
  const stalled = Promise.withResolvers()
  const { uploadFiles, refresh, scope } = setup(async (_, form) => ({ id: form.get("file").name, share: "private" }))
  refresh.mockReturnValueOnce(stalled.promise).mockReturnValueOnce(stalled.promise)
  const batches = [uploadFiles(files.slice(0, 2)), uploadFiles(files.slice(2))]
  await vi.advanceTimersByTimeAsync(1)
  assert.deepEqual(refresh.mock.calls, [[dashboard], [dashboard]])
  const reconnect = () => {
    navigator.onLine = false
    window.dispatchEvent(new Event("offline"))
    navigator.onLine = true
    window.dispatchEvent(new Event("online"))
  }
  reconnect()
  stalled.resolve()
  await Promise.all(batches)
  await vi.runAllTimersAsync()
  assert.deepEqual(refresh.mock.calls, [[dashboard], [dashboard], [dashboard]])
  reconnect()
  assert.equal(refresh.mock.calls.length, 3)
  scope.stop()
})
