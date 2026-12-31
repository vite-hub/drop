import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useIdle, useIntervalFn, useTimeoutFn } from "@vueuse/core"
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
    status: () => "connecting",
    people: () => [],
  }
  connect.mockReturnValue(room)
  for (const [name, value] of Object.entries({
    computed,
    onScopeDispose,
    ref,
    shallowRef,
    watch,
    useIntervalFn,
    useTimeoutFn,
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
  const comments = ref([])
  const presence = scope.run(() =>
    usePresence(ref({ id: "doc" }), { at: () => at.value, enabled: () => true, comments: () => comments.value }),
  )
  return { scope, at, presence, room, visibility, comments }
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

test("typing shares only the anchor, expires, and never forwards a legacy draft", async () => {
  vi.useFakeTimers()
  const { scope, presence, room, at } = openPresence()
  try {
    await vi.dynamicImportSettled()
    const spot = { selector: "h1", x: 50, y: 80 }
    room.people = () => [{ id: "ben", name: "Ben", clientId: 2, color: "red" }]
    room.states = () => new Map([[2, { at: "v1", typing: { spot, text: "private" } }]])
    room.onUpdate.mock.calls[0][0]()
    presence.type({ spot })
    assert.deepEqual(room.setLocal.mock.lastCall, ["typing", { spot }])
    assert.equal(JSON.stringify([presence.people.value, presence.cursors.value]).includes("private"), false)
    await vi.advanceTimersByTimeAsync(5000)
    assert.deepEqual(room.setLocal.mock.lastCall, ["typing", null])
    presence.type({ thread: 7 })
    assert.deepEqual(room.setLocal.mock.lastCall, ["typing", { thread: 7 }])
    at.value = "v2"
    assert.equal(room.setLocal.mock.calls.findLast(([name]) => name === "typing")[1], null)
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

test("polling keeps the agent visible without restarting work after a reply", async () => {
  vi.useFakeTimers()
  const { scope, presence, room, comments } = openPresence()
  try {
    await vi.dynamicImportSettled()
    const notice = room.onNotice.mock.calls[0][0]
    const agent = { type: "watch", owner: "Ada", name: "Codex", image: "/agents/codex.svg", via: "Executor" }
    comments.value = [{ n: 1, messageId: "m", replies: [] }]
    notice(agent)
    assert.equal(presence.people.value[0].agent.owner, "Ada")
    assert.equal(presence.threads.value.size, 0)
    assert.equal(presence.notices.value, 0)
    notice({ ...agent, working: { thread: 1, last: "m" } })
    notice(agent)
    assert.equal(presence.threads.value.get(1).label, "Working")
    comments.value[0].replies.push({ id: "answer" })
    assert.equal(presence.threads.value.size, 0)
    assert.equal(presence.people.value.length, 1)
    await vi.advanceTimersByTimeAsync(60_000)
    assert.equal(presence.people.value.length, 0)
  } finally {
    scope.stop()
  }
})

test("commentsChange ignores this client's own state and reacts only to remote clients", async () => {
  const { scope, presence, room } = openPresence()
  try {
    await vi.dynamicImportSettled()
    room.clientId = 1
    let states = new Map([[1, { comments: "local-1" }]])
    room.states = () => states
    room.onUpdate.mock.calls[0][0]()
    assert.equal(presence.commentsChange.value, 0)

    states = new Map([[1, { comments: "local-2" }]])
    room.onUpdate.mock.calls[0][0]()
    assert.equal(presence.commentsChange.value, 0)

    states = new Map([
      [1, { comments: "local-2" }],
      [2, { comments: "remote-1" }],
    ])
    room.onUpdate.mock.calls[0][0]()
    assert.equal(presence.commentsChange.value, 1)
  } finally {
    scope.stop()
  }
})

test("each peer state is parsed once per tick across people, cursors, threads, and commentsChange", async () => {
  const { scope, at, presence, room } = openPresence()
  try {
    await vi.dynamicImportSettled()
    let reads = 0
    const makeState = (comments) =>
      new Proxy(
        {
          active: true,
          at: "v1",
          cursor: { selector: "h1", x: 100, y: 200 },
          typing: { thread: 3 },
          comments,
        },
        {
          get(target, prop, receiver) {
            if (prop === "comments") reads++
            return Reflect.get(target, prop, receiver)
          },
        },
      )
    let raw = makeState("c1")
    room.people = () => [{ id: "ben", name: "Ben", clientId: 2, color: "#E11D48" }]
    room.states = () => new Map([[2, raw]])

    room.onUpdate.mock.calls[0][0]()
    assert.equal(presence.people.value.length, 1)
    assert.equal(presence.cursors.value.length, 1)
    assert.equal(presence.threads.value.get(3)?.name, "Ben")
    assert.equal(presence.commentsChange.value, 1)
    assert.equal(reads, 1, "peer state parsed once per tick, not once per computed")

    // View-only changes do not re-parse peer states without a new presence tick.
    presence.showCursors.value = false
    assert.equal(presence.cursors.value.length, 0)
    at.value = "v2"
    assert.equal(presence.threads.value.size, 0)
    assert.equal(reads, 1)

    // A new presence tick parses each peer state once again.
    at.value = "v1"
    presence.showCursors.value = true
    raw = makeState("c2")
    room.onUpdate.mock.calls[0][0]()
    assert.equal(presence.people.value.length, 1)
    assert.equal(presence.cursors.value.length, 1)
    assert.equal(presence.threads.value.get(3)?.name, "Ben")
    assert.equal(presence.commentsChange.value, 2)
    assert.equal(reads, 2)
  } finally {
    scope.stop()
  }
})

test("a pointer is shared while another reader has this page active in any tab", async () => {
  const { scope, presence, room } = openPresence()
  try {
    await vi.dynamicImportSettled()
    const ben = { id: "ben", name: "Ben", color: "#E11D48" }
    room.people = () => [
      { ...ben, clientId: 2 },
      { ...ben, clientId: 3 },
    ]
    const here = { at: "v1", active: false }
    room.states = () =>
      new Map([
        [2, { at: "v2" }],
        [3, here],
      ])
    const update = room.onUpdate.mock.calls[0][0]
    update()
    assert.equal(presence.people.value.length, 1)
    const spot = { selector: "h1", x: 5, y: 7 }
    room.setLocal.mockClear()
    presence.point(spot)
    assert.equal(room.setLocal.mock.calls.length, 0)
    here.active = true
    update()
    await nextTick()
    presence.point(spot)
    assert.deepEqual(room.setLocal.mock.lastCall, ["cursor", spot])
    here.at = "v2"
    update()
    await nextTick()
    assert.deepEqual(room.setLocal.mock.lastCall, ["cursor", null])
  } finally {
    scope.stop()
  }
})

test("cursor updates leave reviewers and agent work alone while room and thread changes still reach viewers", async () => {
  const { scope, presence, room, comments } = openPresence()
  try {
    await vi.dynamicImportSettled()
    const update = room.onUpdate.mock.calls[0][0]
    const notice = room.onNotice.mock.calls[0][0]
    const peer = { id: "ben", name: "Ben", clientId: 2, color: "#E11D48" }
    const state = { at: "v1", cursor: { selector: "p", x: 1, y: 2 } }
    let online = true
    room.status = () => (online ? "connected" : "disconnected")
    room.people = () => (online ? [peer] : [])
    room.states = vi.fn(() => (online ? new Map([[2, state]]) : new Map()))
    const read = vi.fn(() => 7)
    comments.value = [
      {
        get n() {
          return read()
        },
        messageId: "m",
        replies: [],
      },
    ]
    update()
    const agent = { type: "watch", owner: "Ada", name: "Codex", image: null, working: { thread: 7, last: "m" } }
    notice(agent)
    assert.equal(presence.threads.value.get(7).label, "Working")
    const render = vi.fn()
    scope.run(() => watch(presence.people, render))
    read.mockClear()
    state.cursor.x = 9
    update()
    await nextTick()
    assert.equal(presence.cursors.value[0].x, 9)
    assert.equal(render.mock.calls.length, 0)
    assert.equal(read.mock.calls.length, 0)

    room.states.mockClear()
    notice(agent)
    await nextTick()
    assert.equal(room.states.mock.calls.length, 0)
    assert.equal(render.mock.calls.length, 0)
    state.typing = { thread: 2 }
    update()
    await nextTick()
    assert.equal(render.mock.calls.length, 1)
    assert.equal(presence.threads.value.get(2).name, "Ben")
    comments.value[0].resolved = true
    assert.equal(presence.threads.value.has(7), false)
    online = false
    update()
    assert.equal(presence.live.value, false)
    assert.equal(presence.threads.value.size, 0)
    assert.equal(presence.cursors.value.length, 0)
    online = true
    peer.name = "Bea"
    update()
    assert.equal(presence.live.value, true)
    assert.equal(presence.commentsChange.value, 2)
    assert.equal(presence.threads.value.get(2).name, "Bea")
  } finally {
    scope.stop()
  }
})
