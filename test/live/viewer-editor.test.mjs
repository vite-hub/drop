import assert from "node:assert/strict"
import { useTimeoutFn } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, readonly, ref, shallowRef, watch, watchEffect } from "vue"
import { useLiveEditor } from "../../app/composables/useLiveEditor.ts"
import { keys } from "../../app/utils/keys.ts"

const { useLiveRoom } = vi.hoisted(() => ({ useLiveRoom: vi.fn() }))
vi.mock("~/composables/live-room", () => ({ useLiveRoom }))

const id = "abcdefghijkl"
const documentId = `drafts/${id}/v3.md`
const scopes = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  useLiveRoom.mockReset()
  vi.unstubAllGlobals()
})

function setup() {
  const drop = ref({ id, version: 3, canEdit: true })
  const save = vi.fn().mockResolvedValue([undefined, {}])
  const disconnect = vi.fn()
  const saveStatus = shallowRef({ digest: "initial", error: null })
  const readOnlyReason = ref()
  const editor = shallowRef({ destroy: vi.fn(), setEditable: vi.fn(), state: { doc: {} } })
  const room = {
    editor,
    edited: ref(false),
    unsaved: ref(false),
    uploading: ref(false),
    realtime: {
      fields: shallowRef(),
      status: ref("connected"),
      provider: shallowRef({ disconnect }),
      readOnlyReason,
      save,
      saveStatus,
    },
  }
  useLiveRoom.mockReturnValue(room)
  const refresh = vi.fn(async () => {})
  const notify = { alert: vi.fn(), fail: vi.fn(), say: vi.fn() }
  const fetch = vi.fn(async () => ({ id, documentId, version: 3, canEdit: true }))
  for (const [name, value] of Object.entries({
    computed,
    effectScope,
    keys,
    onScopeDispose,
    readonly,
    ref,
    shallowRef,
    watch,
    watchEffect,
    useTimeoutFn,
    useConfirm: () => vi.fn(),
    useNotify: () => notify,
    useNuxtData: () => ({ data: shallowRef() }),
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)
  const scope = effectScope()
  scopes.push(scope)
  const live = scope.run(() => useLiveEditor(drop, { publicView: false, refreshDetail: refresh }))
  return { live, drop, room, saveStatus, save, refresh, notify, fetch, disconnect }
}

test("automatic saves refresh the published detail without closing, re-focusing or manually publishing", async () => {
  const { live, room, drop, saveStatus, refresh, fetch, save } = setup()
  await live.open()
  const editor = room.editor.value
  await nextTick()
  assert.equal(refresh.mock.calls.length, 0)
  for (const digest of ["first", "second"]) {
    saveStatus.value = { digest }
    await nextTick()
    drop.value = { ...drop.value, version: 4, liveDocumentId: documentId }
    assert.equal(live.editing.value, true)
    assert.equal(live.writable.value, true)
    assert.equal(live.editor.value, editor)
  }
  assert.equal(refresh.mock.calls.length, 2)
  assert.equal(editor.destroy.mock.calls.length, 0)
  assert.deepEqual(fetch.mock.calls, [[`/api/drops/${id}/edit`, { method: "POST" }]])
  assert.equal(save.mock.calls.length, 0)
})

test("a link-only autosave refreshes resources once even when the digest stays the same", async () => {
  const { live, saveStatus, refresh } = setup()
  await live.open()
  await nextTick()
  saveStatus.value = { digest: "initial", savedAt: new Date(1000), error: null }
  await nextTick()
  assert.equal(refresh.mock.calls.length, 1)
  saveStatus.value = { digest: "initial", savedAt: new Date(1000), error: "Save failed" }
  await nextTick()
  assert.equal(refresh.mock.calls.length, 1)
})

test("page navigation saves pending edits before unmounting and keeps the text after a failed save", async () => {
  const { live, room, save } = setup()
  assert.equal(await live.flush(), true)
  await live.open()
  assert.equal(await live.flush(), true)
  assert.equal(save.mock.calls.length, 0)
  room.edited.value = true
  save.mockResolvedValueOnce([new Error("Offline")])
  assert.equal(await live.flush(), false)
  assert.equal(live.editing.value, true)
  assert.equal(await live.flush(), true)
  assert.equal(save.mock.calls.length, 2)
  assert.equal(room.editor.value.destroy.mock.calls.length, 0)
})

test("moving to comments flushes typing, and waits for uploads and successful persistence", async () => {
  const { live, room, refresh, save, notify } = setup()
  await live.open()
  room.uploading.value = true
  assert.equal(await live.leave(), false)
  assert.equal(save.mock.calls.length, 0)
  assert.equal(live.atRisk.value, true)

  room.uploading.value = false
  room.edited.value = true
  const failure = new Error("Realtime save failed")
  save.mockResolvedValueOnce([failure, undefined])
  assert.equal(await live.leave(), false)
  assert.deepEqual(notify.fail.mock.lastCall, ["Couldn't save your edits", failure])
  assert.equal(live.editing.value, true)
  assert.equal(refresh.mock.calls.length, 0)

  const pending = live.leave()
  room.editor.value.state.doc = {}
  assert.equal(await pending, false)
  assert.equal(live.editing.value, true)
  assert.equal(await live.leave(), true)
  assert.equal(live.editing.value, false)
  assert.equal(refresh.mock.calls.length, 1)
})

test("typing during a refresh keeps the editor open and a manual save refreshes only once", async () => {
  const { live, room, saveStatus, save, refresh } = setup()
  await live.open()
  room.edited.value = true
  save.mockImplementationOnce(async () => {
    saveStatus.value = { digest: "new" }
    return [undefined, {}]
  })
  refresh.mockImplementationOnce(async () => {
    room.editor.value.state.doc = {}
  })
  assert.equal(await live.leave(), false)
  assert.equal(live.editing.value, true)
  assert.equal(refresh.mock.calls.length, 1)
})

test("cancelling while connecting ignores a late response and allows another edit", async () => {
  const { live, fetch } = setup()
  const pending = Promise.withResolvers()
  fetch.mockReturnValueOnce(pending.promise)
  const opening = live.open()
  live.cancelOpen()
  assert.equal(live.opening.value, false)
  pending.resolve({ id, documentId, version: 3 })
  await opening
  assert.equal(live.editing.value, false)
  await live.open()
  assert.equal(live.editing.value, true)
})

test("a stale reader cannot open a newer head, but a returning editor can rejoin its original room", async () => {
  const { live, drop, fetch, notify } = setup()
  fetch.mockResolvedValue({ documentId, version: 4 })
  await live.open()
  assert.equal(live.editing.value, false)
  assert.equal(useLiveRoom.mock.calls.length, 0)
  assert.match(notify.alert.mock.lastCall.join(" "), /v4.*Reload/)
  drop.value = { ...drop.value, version: 4, liveDocumentId: documentId }
  await live.open()
  assert.equal(live.editing.value, true)
})

test("reading, commenting and losing write access never start a writable session or publish", async () => {
  const { live, drop, fetch, room, save, disconnect } = setup()
  drop.value.canEdit = false
  for (const canComment of [false, true]) {
    drop.value.canComment = canComment
    await live.open()
  }
  drop.value.canEdit = true
  assert.equal(fetch.mock.calls.length, 0)
  const opening = live.open()
  drop.value.canEdit = false
  await opening
  assert.equal(live.editing.value, false)
  drop.value.canEdit = true
  await live.open()
  for (const reason of ["access", "document", "version"]) {
    room.realtime.readOnlyReason.value = reason
    assert.equal(live.writable.value, false)
    room.editor.value = { destroy: vi.fn(), setEditable: vi.fn() }
    assert.deepEqual(room.editor.value.setEditable.mock.lastCall, [false, false])
    await live.save()
  }
  room.realtime.readOnlyReason.value = null
  drop.value.canEdit = false
  assert.deepEqual(room.editor.value.setEditable.mock.lastCall, [false, false])
  assert.equal(disconnect.mock.calls.length, 1)
  await live.save()
  assert.equal(save.mock.calls.length, 0)
  assert.equal(fetch.mock.calls.length, 2)
})

test("a save rejection keeps the text available when another publisher replaced the room", async () => {
  const { live, drop, room, saveStatus, disconnect } = setup()
  await live.open()
  saveStatus.value = { digest: "initial", error: "A newer version was published." }
  drop.value = { ...drop.value, version: 4 }
  assert.equal(live.refused.value, 4)
  assert.equal(live.writable.value, false)
  assert.equal(disconnect.mock.calls.length, 1)
  assert.equal(await live.leave(), false)
  assert.equal(room.editor.value.destroy.mock.calls.length, 0)
})

test("an agent publishing before a flush leaves the local text available to copy", async () => {
  const { live, room, fetch, save } = setup()
  await live.open()
  room.edited.value = true
  fetch.mockResolvedValueOnce({ id, version: 4, canEdit: true })
  save.mockResolvedValueOnce([new Error("No access to the previous room")])
  assert.equal(await live.leave(), false)
  await nextTick()
  assert.equal(live.refused.value, 4)
  assert.equal(live.atRisk.value, true)
  assert.equal(await live.leave(), false)
  assert.equal(room.editor.value.destroy.mock.calls.length, 0)
})

test("a delayed access check cannot disconnect an editor that has already rejoined", async () => {
  vi.useFakeTimers()
  try {
    const { live, room, fetch, disconnect } = setup()
    await live.open()
    const pending = Promise.withResolvers()
    fetch.mockRejectedValueOnce(new Error("Offline")).mockReturnValueOnce(pending.promise)
    room.realtime.status.value = "disconnected"
    await nextTick()
    await vi.advanceTimersByTimeAsync(5_000)
    assert.equal(live.writable.value, true)
    await vi.advanceTimersByTimeAsync(30_000)
    for (const call of fetch.mock.calls.slice(1))
      assert.deepEqual(call, [`/api/drops/${id}`, { query: { omit: "content,html" } }])
    room.realtime.status.value = "connected"
    await nextTick()
    pending.resolve({ id, version: 4, canEdit: false })
    await vi.advanceTimersByTimeAsync(30_000)
    assert.equal(disconnect.mock.calls.length, 0)
    assert.equal(live.writable.value, true)
    assert.equal(fetch.mock.calls.length, 3)
  } finally {
    vi.useRealTimers()
  }
})

test("a failed paste can save the body and anchors without the pasted properties", async () => {
  const { live, room, saveStatus, save } = setup()
  await live.open()
  const fields = new Map([["anchor:one", "position"]])
  fields.observe = vi.fn()
  fields.unobserve = vi.fn()
  room.realtime.fields.value = fields
  await nextTick()
  fields.set("frontmatter", "---\nresources: [invalid]\n---")
  fields.observe.mock.calls[0][0]()
  saveStatus.value = { error: "Invalid link" }
  const doc = room.editor.value.state.doc
  assert.equal(live.hasPastedProperties.value, true)
  room.uploading.value = true
  await live.saveWithoutPastedProperties()
  assert.equal(fields.has("frontmatter"), true)
  assert.equal(save.mock.calls.length, 0)
  room.uploading.value = false
  assert.equal(await live.saveWithoutPastedProperties(), true)
  assert.equal(save.mock.calls.length, 1)
  assert.deepEqual([...fields], [["anchor:one", "position"]])
  assert.equal(room.editor.value.state.doc, doc)
})
