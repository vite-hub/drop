import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { effectScope, nextTick, onScopeDispose, ref, watch } from "vue"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("@vite-hub/realtime/client/notices", () => ({ connectRealtimeNotices: connect }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup(realtime) {
  connect.mockClear()
  const data = ref({})
  const wake = vi.fn()
  vi.stubGlobal("keys", { inbox: "inbox" })
  vi.stubGlobal("useInboxDelivery", () => ({ wake }))
  vi.stubGlobal("useNuxtData", () => ({ data }))
  vi.stubGlobal("useRuntimeConfig", () => ({ public: { realtime } }))
  vi.useFakeTimers()
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" })
  for (const [name, value] of Object.entries({ window: { document }, document, watch, onScopeDispose }))
    vi.stubGlobal(name, value)
  const { createSharedComposable, useDebounceFn, useDocumentVisibility, useIntervalFn, useTimeoutFn } =
    await import("@vueuse/core")
  for (const [name, value] of Object.entries({
    createSharedComposable,
    useDebounceFn,
    useDocumentVisibility: () => useDocumentVisibility({ document }),
    useIntervalFn,
    useTimeoutFn,
  }))
    vi.stubGlobal(name, value)
  const { useLiveInbox } = await import("../../app/composables/inbox-room.ts")
  const rooms = []
  connect.mockImplementation(() => {
    const room = {
      destroy: vi.fn(),
      onNotice: (fn) => (room.notice = fn),
      onStatus: (fn) => (room.status = fn),
    }
    rooms.push(room)
    return room
  })
  return { data, document, rooms, useLiveInbox, wake }
}

test("one visible tab shares a private room and refreshes on first connect, reconnect and notices", async () => {
  const { data, document, rooms, useLiveInbox, wake } = await setup(true)
  const user = ref()
  const pending = vi.fn()
  const folder = vi.fn()
  const sidebar = effectScope()
  const page = effectScope()
  try {
    sidebar.run(() =>
      useLiveInbox(
        () => user.value,
        () => "inbox",
        pending,
      ),
    )
    page.run(() => {
      useLiveInbox(
        () => user.value,
        () => "inbox",
        pending,
      )
      useLiveInbox(
        () => user.value,
        () => "inbox:folder",
        folder,
      )
    })
    assert.equal(connect.mock.calls.length, 0)
    user.value = "ada"
    await nextTick()
    assert.deepEqual(connect.mock.calls, [["inbox", "items"]])
    rooms[0].status("connected")
    assert.equal(wake.mock.calls.length, 1)
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(pending.mock.calls.length, 1)
    assert.equal(folder.mock.calls.length, 1)
    await vi.advanceTimersByTimeAsync(120_000)
    assert.equal(pending.mock.calls.length, 1)
    data.value = { nextWakeIn: 1000 }
    await vi.advanceTimersByTimeAsync(1000)
    rooms[0].notice()
    rooms[0].notice()
    await vi.advanceTimersByTimeAsync(200)
    data.value = {}
    await vi.advanceTimersByTimeAsync(60_000)
    assert.equal(pending.mock.calls.length, 2)
    assert.equal(folder.mock.calls.length, 2)
    page.stop()
    rooms[0].status("disconnected")
    rooms[0].status("connected")
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(pending.mock.calls.length, 3)
    assert.equal(folder.mock.calls.length, 2)
    rooms[0].notice()
    document.visibilityState = "hidden"
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(pending.mock.calls.length, 3)
    document.visibilityState = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
    await nextTick()
    user.value = "bob"
    await nextTick()
    assert.equal(rooms[0].destroy.mock.calls.length, 1)
    assert.equal(rooms.length, 2)
  } finally {
    page.stop()
    sidebar.stop()
  }
  assert.equal(rooms[1].destroy.mock.calls.length, 1)
})

test("a tab hidden for under a minute keeps its room and refreshes on return only after a change", async () => {
  const { document, rooms, useLiveInbox, wake } = await setup(true)
  const user = ref("ada")
  const refresh = vi.fn()
  const scope = effectScope()
  const setVisibility = async (state) => {
    document.visibilityState = state
    document.dispatchEvent(new Event("visibilitychange"))
    await nextTick()
  }
  try {
    scope.run(() =>
      useLiveInbox(
        () => user.value,
        () => "inbox",
        refresh,
      ),
    )
    rooms[0].status("connected")
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(refresh.mock.calls.length, 1)

    await setVisibility("hidden")
    await vi.advanceTimersByTimeAsync(10_000)
    await setVisibility("visible")
    await vi.advanceTimersByTimeAsync(5000)
    assert.equal(rooms.length, 1)
    assert.equal(rooms[0].destroy.mock.calls.length, 0)
    assert.equal(refresh.mock.calls.length, 1)
    assert.equal(wake.mock.calls.length, 2)

    await setVisibility("hidden")
    rooms[0].notice()
    rooms[0].notice()
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(refresh.mock.calls.length, 1)
    await setVisibility("visible")
    await vi.advanceTimersByTimeAsync(5000)
    assert.equal(refresh.mock.calls.length, 2)

    await setVisibility("hidden")
    rooms[0].status("disconnected")
    rooms[0].status("connected")
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(refresh.mock.calls.length, 2)
    await setVisibility("visible")
    await vi.advanceTimersByTimeAsync(5000)
    assert.equal(refresh.mock.calls.length, 3)

    await setVisibility("hidden")
    await vi.advanceTimersByTimeAsync(60_000)
    assert.equal(rooms[0].destroy.mock.calls.length, 1)
    await setVisibility("visible")
    assert.equal(rooms.length, 2)
    rooms[1].status("connected")
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(refresh.mock.calls.length, 4)

    await setVisibility("hidden")
    vi.setSystemTime(Date.now() + 120_000)
    await setVisibility("visible")
    assert.equal(rooms[1].destroy.mock.calls.length, 1)
    assert.equal(rooms.length, 3)

    await setVisibility("hidden")
    user.value = undefined
    await nextTick()
    assert.equal(rooms[2].destroy.mock.calls.length, 1)
    await setVisibility("visible")
    await vi.advanceTimersByTimeAsync(120_000)
    assert.equal(rooms.length, 3)
    assert.equal(refresh.mock.calls.length, 4)
  } finally {
    scope.stop()
  }
})

test("without realtime, the visible inbox discovers remote changes even with no known deadline", async () => {
  const { data, document, useLiveInbox } = await setup(false)
  const user = ref("ada")
  const refresh = vi.fn()
  const scope = effectScope()
  const setVisibility = (state) => {
    document.visibilityState = state
    document.dispatchEvent(new Event("visibilitychange"))
  }
  try {
    scope.run(() => {
      useLiveInbox(
        () => user.value,
        () => "inbox",
        refresh,
      )
      useLiveInbox(
        () => user.value,
        () => "inbox",
        refresh,
      )
    })
    assert.equal(data.value.nextWakeIn, undefined)
    await vi.advanceTimersByTimeAsync(60_200)
    assert.equal(refresh.mock.calls.length, 1)
    setVisibility("hidden")
    await vi.advanceTimersByTimeAsync(120_000)
    assert.equal(refresh.mock.calls.length, 1)
    setVisibility("visible")
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(refresh.mock.calls.length, 2)
    await vi.advanceTimersByTimeAsync(60_000)
    assert.equal(refresh.mock.calls.length, 3)
    user.value = undefined
    await vi.advanceTimersByTimeAsync(120_000)
    assert.equal(refresh.mock.calls.length, 3)
    user.value = "bob"
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(refresh.mock.calls.length, 4)
  } finally {
    scope.stop()
  }
  await vi.advanceTimersByTimeAsync(120_000)
  assert.equal(refresh.mock.calls.length, 4)
})

for (const realtime of [false, true]) {
  test(`each missed wake refreshes once with realtime ${realtime ? "enabled" : "disabled"}`, async () => {
    const { data, useLiveInbox } = await setup(realtime)
    const refresh = vi.fn()
    const scope = effectScope()
    try {
      scope.run(() =>
        useLiveInbox(
          () => "ada",
          () => "inbox",
          refresh,
        ),
      )
      assert.equal(connect.mock.calls.length, Number(realtime))
      data.value = { nextWakeIn: 500 }
      await nextTick()
      data.value = { nextWakeIn: 9_000 }
      await vi.advanceTimersByTimeAsync(8_999)
      assert.equal(refresh.mock.calls.length, 0)
      await vi.advanceTimersByTimeAsync(200)
      assert.equal(refresh.mock.calls.length, realtime ? 0 : 1)
      await vi.advanceTimersByTimeAsync(25_000)
      assert.equal(refresh.mock.calls.length, 1)
      data.value = { nextWakeIn: 9_000 }
      await vi.advanceTimersByTimeAsync(25_000)
      assert.equal(refresh.mock.calls.length, 2)
    } finally {
      scope.stop()
    }
  })
}
