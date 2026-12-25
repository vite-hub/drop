import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { computed, effectScope, onScopeDispose, ref, shallowRef, watch } from "vue"
import { useDebounceFn, useIntervalFn, useTimeoutFn } from "@vueuse/core"
import { usePresence } from "../../app/composables/usePresence.ts"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("vite-hub/realtime/client", () => ({ connectRealtimeRoom: connect }))

const syncBlock = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8").match(
  /const FOCUS_REFRESH_REALTIME_MS[\s\S]*?useEventListener\("focus",[\s\S]*?\n\}\)/,
)[0]

beforeEach(() => {
  vi.useFakeTimers()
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
    useIdle: () => ({ idle: ref(false), reset() {} }),
    useDocumentVisibility: () => ref("visible"),
    $fetch: async () => ({ room: "doc-room" }),
  }))
    vi.stubGlobal(name, value)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// One presence room as y-websocket shows it: a socket that closes forgets its peers, and the server replays them
// when it opens again. Each socket message is its own task, so watchers run between two of them.
function createHub() {
  const sockets = []
  const tell = async (socket, change) => {
    change?.(socket.peers)
    for (const listener of socket.updates) listener()
    await vi.advanceTimersByTimeAsync(0)
  }
  const others = (socket) => sockets.filter((other) => other !== socket && other.online)
  const hub = {
    sockets,
    join() {
      const socket = { id: sockets.length + 1, local: {}, peers: new Map(), online: false, updates: [], notices: [] }
      sockets.push(socket)
      return {
        clientId: socket.id,
        destroy() {},
        onUpdate: (listener) => socket.updates.push(listener),
        onNotice: (listener) => socket.notices.push(listener),
        people: () => [],
        states: () => new Map(socket.peers),
        status: () => (socket.online ? "connected" : "connecting"),
        setLocal(field, value) {
          socket.local = { ...socket.local, [field]: value }
          if (socket.online) socket.outbox = true
        },
      }
    },
    async flush() {
      for (const socket of sockets.filter((item) => item.outbox)) {
        socket.outbox = false
        for (const other of others(socket)) await tell(other, (peers) => peers.set(socket.id, socket.local))
      }
    },
    async open(socket) {
      socket.online = true
      await tell(socket)
      const here = others(socket)
      await tell(socket, (peers) => here.forEach((other) => peers.set(other.id, other.local)))
      for (const other of here) await tell(other, (peers) => peers.set(socket.id, socket.local))
    },
    async close(socket) {
      socket.online = false
      await tell(socket, (peers) => peers.clear())
      for (const other of others(socket)) await tell(other, (peers) => peers.delete(socket.id))
    },
    async restart() {
      for (const socket of sockets) socket.online = false
      for (const socket of sockets) await tell(socket, (peers) => peers.clear())
      for (const socket of sockets) await hub.open(socket)
    },
    async notice() {
      for (const socket of sockets.filter((item) => item.online)) {
        for (const listener of socket.notices) listener({ type: "comments" })
      }
      await vi.advanceTimersByTimeAsync(0)
    },
  }
  connect.mockImplementation(() => hub.join())
  return hub
}

async function openRoom(count) {
  const hub = createHub()
  const scope = effectScope()
  const viewers = []
  for (let index = 0; index < count; index++) {
    const viewer = { syncs: 0, wrote: -Infinity }
    const onWrote = []
    const state = {
      preferPrimaryComments() {},
      wroteRecently: () => Date.now() - viewer.wrote < 3000,
      onWrote: (listener) => onWrote.push(listener),
    }
    scope.run(() => {
      const presence = usePresence(ref({ id: "doc" }), { at: () => "v1", enabled: () => true, comments: () => [] })
      onWrote.push(() => presence.commented())
      new Function(
        "watch",
        "useEventListener",
        "useDebounceFn",
        "state",
        "presence",
        "drop",
        "me",
        "visitor",
        "trashed",
        "realtimeEnabled",
        "refreshComments",
        syncBlock,
      )(
        watch,
        () => {},
        useDebounceFn,
        state,
        presence,
        ref({ id: "doc" }),
        ref({ id: "ada" }),
        ref(false),
        ref(false),
        true,
        () => viewer.syncs++,
      )
    })
    // The page saved a comment, edit or resolve: its own tab marks the write and shows a new token to the room.
    viewer.write = async () => {
      viewer.wrote = Date.now()
      for (const listener of onWrote) listener()
      await hub.flush()
    }
    viewers.push(viewer)
  }
  await vi.dynamicImportSettled()
  await vi.advanceTimersByTimeAsync(0)
  viewers.forEach((viewer, index) => (viewer.socket = hub.sockets[index]))
  for (const viewer of viewers) await hub.open(viewer.socket)
  const settle = async () => {
    await vi.advanceTimersByTimeAsync(60_000)
    const syncs = viewers.map((viewer) => viewer.syncs)
    for (const viewer of viewers) viewer.syncs = 0
    return syncs
  }
  return { hub, scope, viewers, settle }
}

const sum = (syncs) => syncs.reduce((total, value) => total + value, 0)

test.each([2, 5, 50])("%i viewers sync comments once per write and once per own connection", async (count) => {
  const { hub, scope, viewers, settle } = await openRoom(count)
  const [writer, away] = viewers
  try {
    assert.deepEqual(await settle(), Array(count).fill(1), "each tab syncs once when it connects")

    // A new comment: the server's notice reaches every tab, then the writer's token reaches the others.
    writer.wrote = Date.now()
    await vi.advanceTimersByTimeAsync(40)
    await hub.notice()
    await vi.advanceTimersByTimeAsync(50)
    await writer.write()
    assert.deepEqual(await settle(), [0, ...Array(count - 1).fill(1)], "the notice and the token share one sync")

    // An edit or a resolve sends no notice: the token alone reaches the others, and soon.
    await writer.write()
    await vi.advanceTimersByTimeAsync(250)
    assert.deepEqual(
      viewers.map((viewer) => viewer.syncs),
      [0, ...Array(count - 1).fill(1)],
    )
    assert.equal(sum(await settle()), count - 1)

    // A tab leaves and comes back: nobody else syncs, and it syncs once for what it missed.
    await hub.close(away.socket)
    assert.equal(sum(await settle()), 0, "a leave is not a comment")
    await writer.write()
    await settle()
    await hub.open(away.socket)
    assert.deepEqual(await settle(), [0, 1, ...Array(count - 2).fill(0)], "a join is not a comment for the others")

    // The server restarts: every socket closes at once, then they come back one after another.
    await hub.restart()
    assert.deepEqual(await settle(), Array(count).fill(1), "each tab syncs once after the restart")
  } finally {
    scope.stop()
  }
})

test("a change that arrives while a sync is running gets its own sync", async () => {
  const { scope, viewers, settle } = await openRoom(2)
  const [writer, reader] = viewers
  try {
    await settle()
    await writer.write()
    await vi.advanceTimersByTimeAsync(250)
    assert.equal(reader.syncs, 1)
    await writer.write()
    assert.equal(reader.syncs, 1)
    await vi.advanceTimersByTimeAsync(250)
    assert.equal(reader.syncs, 2)
  } finally {
    scope.stop()
  }
})

test("a viewer alone in the room syncs once when its connection drops and comes back", async () => {
  const { hub, scope, viewers, settle } = await openRoom(1)
  const [viewer] = viewers
  try {
    assert.deepEqual(await settle(), [1])
    await hub.close(viewer.socket)
    assert.deepEqual(await settle(), [0])
    await hub.open(viewer.socket)
    assert.deepEqual(await settle(), [1])
    await hub.restart()
    assert.deepEqual(await settle(), [1])
  } finally {
    scope.stop()
  }
})
