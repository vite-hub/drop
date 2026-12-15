import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { effectScope, nextTick, ref, shallowRef, watch } from "vue"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("vite-hub/realtime/client", () => ({ connectRealtimeRoom: connect }))
afterEach(() => {
  vi.unstubAllGlobals()
  connect.mockReset()
})

/** A room of the latest-version definition, whose save status the test sets as the server would. */
function fakeRoom() {
  let status
  const listeners = new Set()
  const notices = new Set()
  return {
    destroy: vi.fn(() => {
      listeners.clear()
      notices.clear()
    }),
    onUpdate: (listener) => listeners.add(listener),
    onNotice: (listener) => notices.add(listener),
    saveStatus: () => status,
    seed(digest) {
      status = digest === undefined ? undefined : { digest, savedAt: null, savedBy: null, error: null, issues: [] }
      for (const listener of listeners) listener()
    },
    notify(body) {
      for (const listener of notices) listener(body)
    },
  }
}

test("a reader follows the digest of the link's latest room through the editor-free room client", async () => {
  for (const [name, value] of Object.entries({ ref, shallowRef, watch })) vi.stubGlobal(name, value)
  const rooms = []
  connect.mockImplementation(() => rooms[rooms.push(fakeRoom()) - 1])
  const { useLatestRoom } = await import("../../app/composables/latest-room.ts")
  const link = ref("abc")
  const enabled = ref(true)
  const scope = effectScope()
  const latest = scope.run(() =>
    useLatestRoom(
      () => link.value,
      () => enabled.value,
    ),
  )
  try {
    assert.deepEqual(connect.mock.calls, [["latest", "abc"]])
    const none = { version: 0, draft: false, rev: 0 }
    assert.deepEqual(latest.value, none, "nothing until the room syncs")
    rooms[0].seed("3")
    assert.deepEqual(latest.value, { version: 3, draft: false, rev: 0 })
    // Publishing re-seeds the room: the status is gone while the client joins the new seed, and it keeps the last one.
    rooms[0].seed(undefined)
    assert.equal(latest.value.version, 3)
    rooms[0].seed("4")
    assert.equal(latest.value.version, 4)
    rooms[0].seed("4@500")
    assert.equal(latest.value.updatedAt, 500)
    rooms[0].seed("4@600")
    assert.equal(latest.value.updatedAt, 600, "squashed edits refresh the same version")
    // An agent's draft of v5 marks the digest, and each write's notice raises the rev; the version stays v4.
    rooms[0].notify({ type: "draft", rev: 1 })
    rooms[0].seed("4+draft")
    assert.deepEqual(latest.value, { version: 4, draft: true, rev: 1 }, "a notice may come before the new seed")
    rooms[0].notify({ type: "draft", rev: 2 })
    assert.deepEqual(latest.value, { version: 4, draft: true, rev: 2 })
    rooms[0].notify({ type: "draft", rev: 1 })
    rooms[0].notify({ type: "approval" })
    assert.equal(latest.value.rev, 2, "an older or other notice changes nothing")
    const before = latest.value
    rooms[0].seed(undefined)
    assert.equal(latest.value, before, "disconnect keeps the last snapshot")
    rooms[0].seed("4+draft")
    assert.equal(latest.value.resync, (before.resync ?? 0) + 1, "same digest still invalidates the draft on resync")
    assert.equal(latest.value.rev, 2, "the latest notice remains monotonic")
    const after = latest.value
    rooms[0].seed("4+draft")
    assert.equal(latest.value, after, "unrelated room updates don't re-invalidate the draft")
    rooms[0].seed("5")
    assert.deepEqual(latest.value, { version: 5, draft: false, rev: 0 }, "the next draft counts its writes from 1")

    link.value = "def"
    await nextTick()
    assert.equal(rooms[0].destroy.mock.calls.length, 1, "it leaves the old link's room")
    assert.deepEqual(connect.mock.lastCall, ["latest", "def"])
    assert.deepEqual(latest.value, none)

    enabled.value = false
    await nextTick()
    assert.equal(rooms[1].destroy.mock.calls.length, 1, "following off leaves the room")
    assert.equal(connect.mock.calls.length, 2)
    enabled.value = true
    await nextTick()
    assert.equal(connect.mock.calls.length, 3)
  } finally {
    scope.stop()
  }
  assert.equal(rooms[2].destroy.mock.calls.length, 1, "leaving the scope leaves the room")
})

test("the digest reads as a version, with a flag while an agent streams the next one", async () => {
  const { latestDigest, parseLatestDigest } = await import("../../shared/latest-digest.ts")
  assert.equal(latestDigest(7, false), "7")
  assert.equal(latestDigest(7, true), "7+draft")
  assert.deepEqual(parseLatestDigest("7"), { version: 7, draft: false })
  assert.deepEqual(parseLatestDigest("7+draft"), { version: 7, draft: true })
  for (const unknown of [undefined, null, "", "draft", "7+other"])
    assert.deepEqual(parseLatestDigest(unknown), { version: 0, draft: false })
})
