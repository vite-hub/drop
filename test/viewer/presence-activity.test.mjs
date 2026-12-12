import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useIdle } from "@vueuse/core"
import { usePresence } from "../../app/composables/usePresence.ts"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("vite-hub/realtime/client", () => ({ connectRealtimeRoom: connect }))
afterEach(() => vi.unstubAllGlobals())

function openPresence(fetch = async () => ({ room: "doc-room" })) {
  const frameHost = new EventTarget()
  frameHost.document = Object.assign(new EventTarget(), { hidden: false })
  const visibility = ref("visible")
  const room = {
    destroy: vi.fn(),
    onUpdate: vi.fn(),
    onNotice: vi.fn(),
    setLocal: vi.fn(),
    states: () => new Map(),
    people: () => [],
  }
  connect.mockReturnValue(room)
  for (const [name, value] of Object.entries({
    computed,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    useRuntimeConfig: () => ({ public: { realtime: true } }),
    useMe: () => ({ data: ref({ id: "ada", name: "Ada" }) }),
    useMounted: () => ref(true),
    useLocalStorage: () => ref(true),
    useIdle: (timeout) => useIdle(timeout, { window: frameHost }),
    useDocumentVisibility: () => visibility,
    $fetch: fetch,
  }))
    vi.stubGlobal(name, value)

  const scope = effectScope()
  const at = ref("v1")
  const presence = scope.run(() => usePresence(ref({ id: "doc" }), { at: () => at.value, enabled: () => true }))
  return { scope, at, presence, room, visibility }
}

test("frame input wakes a reviewer and restarts the idle deadline, while a hidden tab stays away", async () => {
  vi.useFakeTimers()
  const { scope, presence, room, visibility } = openPresence()
  try {
    await vi.dynamicImportSettled()
    assert.deepEqual(room.setLocal.mock.calls[0], ["active", true])
    await vi.advanceTimersByTimeAsync(60_000)
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", false])

    presence.activity()
    await nextTick()
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", true])
    await vi.advanceTimersByTimeAsync(59_000)
    presence.activity()
    await vi.advanceTimersByTimeAsync(59_000)
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", true])
    await vi.advanceTimersByTimeAsync(1000)
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", false])

    visibility.value = "hidden"
    presence.activity()
    await nextTick()
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", false])
    visibility.value = "visible"
    await nextTick()
    assert.deepEqual(room.setLocal.mock.lastCall, ["active", true])
  } finally {
    scope.stop()
  }
})

test("a selection made before joining reaches the room and clears before switching pages", async () => {
  const lookup = Promise.withResolvers()
  const { scope, at, presence, room } = openPresence(() => lookup.promise)
  const selection = { selector: "h1", start: 0, end: 2 }
  try {
    presence.select(selection)
    assert.deepEqual(room.setLocal.mock.calls, [])
    lookup.resolve({ room: "doc-room" })
    await vi.dynamicImportSettled()
    assert.deepEqual(room.setLocal.mock.calls.slice(-2), [
      ["at", "v1"],
      ["selection", selection],
    ])
    room.setLocal.mockClear()
    at.value = "v2"
    assert.deepEqual(
      room.setLocal.mock.calls.filter(([field]) => field === "at" || field === "selection"),
      [
        ["selection", null],
        ["at", "v2"],
      ],
    )
  } finally {
    scope.stop()
  }
})
