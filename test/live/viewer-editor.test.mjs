import assert from "node:assert/strict"
import { useTimeoutFn } from "@vueuse/core"
import { test, vi } from "vite-plus/test"
import { computed, effectScope, onScopeDispose, readonly, ref, shallowRef, watch } from "vue"
import { useLiveEditor } from "../../app/composables/useLiveEditor.ts"
import { keys } from "../../app/utils/keys.ts"

const { useLiveRoom } = vi.hoisted(() => ({ useLiveRoom: vi.fn() }))
vi.mock("~/composables/live-room", () => ({ useLiveRoom }))

test("the editor requires a reload before editing a newer draft than the viewer shows", async () => {
  const id = "abcdefghijkl"
  const drop = ref({ id, version: 1, canEdit: true })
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
    $fetch: fetch,
  })) {
    vi.stubGlobal(name, value)
  }
  const scope = effectScope()
  try {
    const live = scope.run(() => useLiveEditor(drop, { publicView: false }))
    await live.open()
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
    refreshNuxtData: refresh,
    navigateTo: navigate,
    $fetch: fetch,
  })) {
    vi.stubGlobal(name, value)
  }
  const scope = effectScope()
  try {
    const live = scope.run(() => useLiveEditor(drop, { publicView: false }))
    await live.publishKept()
    assert.deepEqual(fetch.mock.calls, [[`/api/drops/${id}/versions`, { method: "POST", body: { version: 3 } }]])
    assert.equal(live.editing.value, false)
    assert.equal(useLiveRoom.mock.calls.length, 0)
    assert.deepEqual(done.mock.lastCall, ["Published v4"])
    assert.deepEqual(navigate.mock.lastCall, [{ path: `/drops/${id}`, query: {} }])
    assert.equal(fail.mock.calls.length, 0)
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})
