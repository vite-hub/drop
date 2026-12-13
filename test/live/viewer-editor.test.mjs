import assert from "node:assert/strict"
import { useTimeoutFn } from "@vueuse/core"
import { test, vi } from "vite-plus/test"
import { computed, effectScope, onScopeDispose, readonly, ref, shallowRef, watch } from "vue"
import { useLiveEditor } from "../../app/composables/useLiveEditor.ts"
import { keys } from "../../app/utils/keys.ts"

const { useLiveRoom } = vi.hoisted(() => ({ useLiveRoom: vi.fn() }))
vi.mock("~/composables/live-room", () => ({ useLiveRoom }))

test("Save waits for the first image upload and keeps the editor open until Realtime saves", async () => {
  const id = "abcdefghijkl"
  const drop = ref({ id, version: 3, canEdit: true })
  const failure = new Error("Realtime save failed")
  const save = vi.fn().mockResolvedValueOnce([failure, undefined]).mockResolvedValue([undefined, {}])
  const destroy = vi.fn()
  const edited = ref(false)
  const uploading = ref(false)
  const say = vi.fn()
  const fail = vi.fn()
  const refresh = vi.fn(async () => {})
  useLiveRoom.mockReturnValue({
    edited,
    unsaved: ref(false),
    editor: shallowRef({ destroy, state: { doc: {} } }),
    uploading,
    realtime: { status: ref("connected"), provider: shallowRef(), readOnlyReason: ref(), save },
  })
  for (const [name, value] of Object.entries({
    computed,
    effectScope,
    keys,
    onScopeDispose,
    readonly,
    ref,
    shallowRef,
    watch,
    useTimeoutFn,
    useConfirm: () => vi.fn(),
    useNotify: () => ({ fail, say }),
    useNuxtData: () => ({ data: shallowRef() }),
    useRouter: () => ({ currentRoute: shallowRef({}) }),
    refreshNuxtData: vi.fn(),
    $fetch: vi.fn(async () => ({ documentId: `drafts/${id}/v3.md` })),
  })) {
    vi.stubGlobal(name, value)
  }
  const scope = effectScope()
  try {
    const live = scope.run(() => useLiveEditor(drop, { publicView: false, refreshDetail: refresh }))
    await live.open()
    uploading.value = true
    await live.leave()
    assert.equal(live.editing.value, true)
    assert.equal(destroy.mock.calls.length, 0)
    assert.equal(save.mock.calls.length, 0)
    assert.deepEqual(say.mock.lastCall, ["Wait for images to finish uploading before saving"])
    say.mockClear()

    uploading.value = false
    edited.value = true
    await live.leave()
    assert.equal(live.editing.value, true)
    assert.equal(destroy.mock.calls.length, 0)
    assert.equal(say.mock.calls.length, 0)
    assert.equal(refresh.mock.calls.length, 0)
    assert.deepEqual(fail.mock.lastCall, ["Couldn't save your edits", failure])

    await live.leave()
    assert.equal(live.editing.value, false)
    assert.equal(destroy.mock.calls.length, 1)
    assert.equal(refresh.mock.calls.length, 1)
    assert.match(say.mock.lastCall?.[0] ?? "", /^Saved\./)
  } finally {
    scope.stop()
    useLiveRoom.mockClear()
    vi.unstubAllGlobals()
  }
})

test("the editor requires a reload before editing a newer draft than the viewer shows", async () => {
  const id = "abcdefghijkl"
  const drop = ref({ id, version: 1, canEdit: true, unpublishedEdits: true })
  const alert = vi.fn()
  const say = vi.fn()
  const done = vi.fn()
  const fail = vi.fn()
  const save = vi.fn()
  useLiveRoom.mockReturnValue({
    edited: ref(false),
    unsaved: ref(false),
    editor: shallowRef(),
    uploading: ref(false),
    realtime: { status: ref("connected"), provider: shallowRef(), readOnlyReason: ref(), save },
  })
  const fetch = vi.fn(async (path) =>
    path.endsWith("/edit") ? { documentId: `drafts/${id}/v2.md` } : { unchanged: true },
  )
  for (const [name, value] of Object.entries({
    computed,
    effectScope,
    keys,
    onScopeDispose,
    readonly,
    ref,
    shallowRef,
    watch,
    useTimeoutFn,
    useConfirm: () => vi.fn(),
    useNotify: () => ({ alert, done, fail, say }),
    useNuxtData: () => ({ data: shallowRef() }),
    useRouter: () => ({ currentRoute: shallowRef({}) }),
    $fetch: fetch,
  })) {
    vi.stubGlobal(name, value)
  }
  const scope = effectScope()
  try {
    const live = scope.run(() => useLiveEditor(drop, { publicView: false, refreshDetail: vi.fn() }))
    const opening = live.open()
    await live.publishKept()
    await opening
    assert.equal(fetch.mock.calls.length, 1)
    assert.equal(live.editing.value, false)
    assert.equal(useLiveRoom.mock.calls.length, 0)
    assert.match(alert.mock.lastCall?.join(" ") ?? "", /v2.*Reload/)

    drop.value = { ...drop.value, version: 2 }
    await live.open()
    assert.equal(live.editing.value, true)
    await live.publish()
    assert.equal(save.mock.calls.length, 1)
    assert.deepEqual(fetch.mock.lastCall, [
      `/api/drops/${id}/versions`,
      { method: "POST", body: { version: 2, force: false } },
    ])
    assert.equal(fail.mock.calls.length, 0)
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})

test("a draft kept when the editor closed publishes from the doc without opening the editor", async () => {
  const id = "abcdefghijkl"
  const drop = ref({ id, version: 3, canEdit: true, unpublishedEdits: true })
  const done = vi.fn()
  const fail = vi.fn()
  const refresh = vi.fn(async () => {})
  const navigate = vi.fn(async () => {})
  const fetch = vi.fn(async () => ({ id, version: 4 }))
  const currentRoute = shallowRef({})
  for (const [name, value] of Object.entries({
    computed,
    effectScope,
    keys,
    onScopeDispose,
    readonly,
    ref,
    shallowRef,
    watch,
    useTimeoutFn,
    useConfirm: () => vi.fn(),
    useNotify: () => ({ alert: vi.fn(), done, fail, say: vi.fn(), privateEmbeds: vi.fn() }),
    useNuxtData: () => ({ data: shallowRef() }),
    useRouter: () => ({ currentRoute }),
    refreshNuxtData: refresh,
    navigateTo: navigate,
    $fetch: fetch,
  })) {
    vi.stubGlobal(name, value)
  }
  const scope = effectScope()
  try {
    const live = scope.run(() => useLiveEditor(drop, { publicView: false, refreshDetail: vi.fn() }))
    const publishing = live.publishKept()
    await live.open()
    await publishing
    assert.deepEqual(fetch.mock.calls, [[`/api/drops/${id}/versions`, { method: "POST", body: { version: 3 } }]])
    assert.equal(live.editing.value, false)
    assert.equal(useLiveRoom.mock.calls.length, 0)
    assert.deepEqual(done.mock.lastCall, ["Published v4"])
    assert.deepEqual(navigate.mock.lastCall, [{ path: `/drops/${id}`, query: {} }])
    assert.equal(fail.mock.calls.length, 0)

    navigate.mockClear()
    refresh.mockClear()
    const pending = live.publishKept()
    currentRoute.value = { path: "/drops/another-drop" }
    await pending
    assert.deepEqual(refresh.mock.calls, [[[keys.drops, keys.tree, keys.pinned, keys.usage]]])
    assert.equal(navigate.mock.calls.length, 0)
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})
