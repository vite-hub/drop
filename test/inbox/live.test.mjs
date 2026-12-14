import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { effectScope, nextTick, onScopeDispose, ref, watch } from "vue"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("@vite-hub/realtime/client/notices", () => ({ connectRealtimeNotices: connect }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test("one visible tab shares a private room and refreshes on first connect, reconnect and notices", async () => {
  vi.useFakeTimers()
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" })
  for (const [name, value] of Object.entries({ window: { document }, document, watch, onScopeDispose }))
    vi.stubGlobal(name, value)
  const { createSharedComposable, useDebounceFn, useDocumentVisibility } = await import("@vueuse/core")
  for (const [name, value] of Object.entries({ createSharedComposable, useDebounceFn, useDocumentVisibility }))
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
    await vi.advanceTimersByTimeAsync(200)
    assert.equal(pending.mock.calls.length, 1)
    assert.equal(folder.mock.calls.length, 1)
    rooms[0].notice()
    rooms[0].notice()
    await vi.advanceTimersByTimeAsync(200)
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
    assert.equal(rooms[0].destroy.mock.calls.length, 1)
    assert.equal(pending.mock.calls.length, 3)
    document.visibilityState = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
    await nextTick()
    user.value = "bob"
    await nextTick()
    assert.equal(rooms[1].destroy.mock.calls.length, 1)
    assert.equal(rooms.length, 3)
  } finally {
    page.stop()
    sidebar.stop()
  }
  assert.equal(rooms[2].destroy.mock.calls.length, 1)
})
