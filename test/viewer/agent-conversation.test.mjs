// The owner's side of the private conversation: a message shows the moment it's sent, and the room brings the rest.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { useThrottleFn } from "@vueuse/core"
import { ModuleKind, transpileModule } from "typescript"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { isFinalStatus, isPendingStart } from "../../app/utils/agent-status.ts"

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock("@vite-hub/realtime/client/notices", () => ({ connectRealtimeNotices: connect }))

const REQUEST = "5f0c1b1e-7d3f-4c53-9d53-0c7a5a1f4a10"
const AUTHOR = { id: "ada", name: "Ada" }
const stored = (id, body) => ({
  id,
  body,
  authorId: "ada",
  authorName: "Ada",
  authorImage: null,
  agent: null,
  mentions: [],
  createdAt: 1,
  editedAt: null,
  mine: true,
  attachments: [],
})
const conversationOf = (thread = [], statuses = {}) => ({
  thread,
  statuses,
  responsible: null,
  sessions: [],
  machine: { label: "laptop", online: true, canStart: true },
  version: 1,
  pageActions: [],
  start: { project: null, last: null, allowed: true },
})

let rooms, calls, server, hold, realtime
const count = (method) => calls.filter((call) => call.method === method).length

/** VueUse's interval, which starts no timer outside a browser. */
function useIntervalFn(run, every) {
  let timer
  const pause = () => {
    clearInterval(timer)
    timer = undefined
  }
  const resume = () => {
    pause()
    timer = setInterval(run, every.value)
  }
  vue.watch(every, () => timer && resume())
  return { pause, resume }
}

function fakeRoom() {
  const notices = new Set()
  const statuses = new Set()
  return {
    destroy: vi.fn(),
    onNotice: (listener) => notices.add(listener),
    onStatus: (listener) => statuses.add(listener),
    notify: (body = { type: "agent" }) => notices.forEach((listener) => listener(body)),
    status: (status) => statuses.forEach((listener) => listener(status)),
  }
}

beforeEach(() => {
  rooms = []
  calls = []
  server = conversationOf()
  hold = {}
  realtime = false
  connect.mockImplementation(() => rooms[rooms.push(fakeRoom()) - 1])
  const auto = {
    ...vue,
    useIntervalFn,
    useThrottleFn,
    isFinalStatus,
    isPendingStart,
    useDocumentVisibility: () => vue.ref("visible"),
    useRuntimeConfig: () => ({ public: { realtime } }),
    errorText: (error, fallback) => error?.message ?? fallback,
    withImages: (data) => data,
    // A test that sets `hold.GET` or `hold.POST` to a promise keeps that request open until it settles.
    $fetch: async (url, { method = "GET", body } = {}) => {
      calls.push({ url, method, body })
      const answer = method === "GET" ? server : await hold[method]
      await hold[method]
      return answer
    },
  }
  for (const [name, value] of Object.entries(auto)) vi.stubGlobal(name, value)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  connect.mockReset()
})

async function open() {
  const { useAgentConversation } = await import("../../app/composables/useAgentConversation.ts")
  const scope = vue.effectScope()
  const agent = scope.run(() =>
    useAgentConversation(
      "card",
      () => true,
      () => AUTHOR,
    ),
  )
  await vi.waitFor(() => assert.ok(agent.conversation.value))
  return { agent, scope }
}

/** A promise the test settles by hand, as a slow server would. */
function later() {
  let settle
  const promise = new Promise((resolve, reject) => (settle = { resolve, reject }))
  return Object.assign(promise, settle)
}

test("a sent message shows before the server answers, and the answer takes its place without another read", async () => {
  const { agent, scope } = await open()
  try {
    hold.GET = later()
    const stale = agent.refresh()
    hold.POST = later()
    const sent = agent.send({ body: "Ship it", comments: [2], requestId: REQUEST }, [])
    const [row] = agent.conversation.value.thread
    assert.deepEqual(
      { id: row.id, body: row.body, authorId: row.authorId, mine: row.mine, comments: row.comments },
      { id: `pending:${REQUEST}`, body: "Ship it", authorId: "ada", mine: true, comments: [2] },
    )
    // The poll that was already on its way answers without the message, and must not take the row away.
    hold.GET.resolve()
    await stale
    assert.equal(agent.conversation.value.thread.length, 1)
    hold.POST.resolve({ message: stored("m1", "Ship it"), status: { status: "sent", at: 5 } })
    await sent
    assert.deepEqual(
      agent.conversation.value.thread.map(({ id }) => id),
      ["m1"],
    )
    assert.deepEqual(agent.conversation.value.statuses, { m1: { status: "sent", at: 5 } })
    assert.deepEqual({ posts: count("POST"), gets: count("GET") }, { posts: 1, gets: 2 }, "the first read and the poll")
  } finally {
    scope.stop()
  }
})

test("a message the server refuses leaves the thread, and a cancel marks the row without a read", async () => {
  server = conversationOf([stored("m1", "Earlier")], { m1: { status: "sent", at: 1 } })
  const { agent, scope } = await open()
  try {
    hold.POST = later()
    const sent = agent.send({ body: "Ship it", comments: [], requestId: REQUEST }, [])
    assert.equal(agent.conversation.value.thread.length, 2)
    hold.POST.reject(new Error("offline"))
    await assert.rejects(sent, /offline/)
    assert.deepEqual(
      agent.conversation.value.thread.map(({ id }) => id),
      ["m1"],
    )
    hold = {}
    await agent.cancel("m1")
    assert.equal(agent.conversation.value.statuses.m1.status, "cancelled")
    assert.equal(count("GET"), 1)
  } finally {
    scope.stop()
  }
})

function composer(send) {
  const source = readFileSync(new URL("../../app/components/viewer/ViewerAgentComposer.vue", import.meta.url), "utf8")
  const { content } = compileScript(parse(source).descriptor, { id: "composer" })
  const files = vue.ref([])
  const auto = {
    useImagePicks: () => ({ files, picks: files, problem: vue.ref() }),
    useTemplateRef: () => vue.ref(),
    useTextareaAutosize: () => {},
    useMediaQuery: () => vue.ref(false),
    needsLook: () => true,
    canSuggest: () => true,
    errorText: (error) => error.message,
  }
  const exports = {}
  new Function(
    "require",
    "exports",
    ...Object.keys(auto),
    "ref",
    "computed",
    "watch",
    transpileModule(content, {
      compilerOptions: { module: ModuleKind.CommonJS },
    }).outputText,
  )(() => vue, exports, ...Object.values(auto), vue.ref, vue.computed, vue.watch)
  const comments = [{ id: "c2", n: 2, mine: true, agent: null }]
  return { files, ...exports.default.setup({ comments, send }, { expose() {} }) }
}

test("the composer empties as the message leaves and takes everything back when it fails, to retry the same request", async () => {
  const requests = []
  let answer = later()
  const draft = composer((data, files) => {
    requests.push({ ...data, files })
    return answer
  })
  const image = new File(["x"], "shot.png", { type: "image/png" })
  draft.body.value = "Ship it"
  draft.tick("c2", true)
  draft.files.value = [image]
  const first = draft.submit()
  assert.deepEqual(
    { body: draft.body.value, ticked: draft.ticked.value, files: draft.files.value },
    { body: "", ticked: [], files: [] },
  )
  answer.reject(new Error("offline"))
  await first
  assert.deepEqual(
    { body: draft.body.value, ticked: draft.ticked.value, files: draft.files.value, error: draft.error.value },
    { body: "Ship it", ticked: ["c2"], files: [image], error: "offline" },
  )
  answer = Promise.resolve()
  await draft.submit()
  assert.deepEqual(requests[1], { body: "Ship it", comments: [2], requestId: requests[0].requestId, files: [image] })
  assert.equal(draft.body.value, "")
})

test("a room notice brings one read, and the fast poll stops while the room is open", async () => {
  realtime = true
  server = conversationOf([stored("m1", "Ship it")], { m1: { status: "sent", at: 1 } })
  vi.useFakeTimers()
  const { agent, scope } = await open()
  try {
    assert.deepEqual(connect.mock.calls, [["conversation", "card"]])
    assert.equal(count("GET"), 1)
    await vi.advanceTimersByTimeAsync(5000)
    assert.equal(count("GET"), 2, "until the room opens, a waiting message is polled every 5 s")
    await vi.advanceTimersByTimeAsync(1000)
    rooms[0].status("connected")
    await vi.advanceTimersByTimeAsync(1000)
    assert.equal(count("GET"), 3, "opening the room after a delay catches up once")
    await vi.advanceTimersByTimeAsync(20_000)
    assert.equal(count("GET"), 3)
    server = conversationOf(server.thread, { m1: { status: "delivered", at: 2 } })
    rooms[0].notify()
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(count("GET"), 4)
    assert.equal(agent.conversation.value.statuses.m1.status, "delivered")
    await vi.advanceTimersByTimeAsync(30_000)
    assert.equal(count("GET"), 5, "one safety poll in 30 s")
    rooms[0].status("disconnected")
    await vi.advanceTimersByTimeAsync(5000)
    assert.equal(count("GET"), 6, "a closed room falls back to the fast poll")
    rooms[0].status("connected")
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(count("GET"), 7, "reconnecting after a drop catches up at once")
  } finally {
    scope.stop()
  }
  assert.equal(rooms[0].destroy.mock.calls.length, 1)
})

test("without realtime no room opens and a waiting message keeps the 5 s poll", async () => {
  server = conversationOf([stored("m1", "Ship it")], { m1: { status: "sent", at: 1 } })
  vi.useFakeTimers()
  const { scope } = await open()
  try {
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(count("GET"), 3)
    assert.equal(connect.mock.calls.length, 0)
  } finally {
    scope.stop()
  }
})

test("open does not double-read on immediate connect, self-send notice skips refetch, and a notice during send catches up", async () => {
  realtime = true
  const { agent, scope } = await open()
  try {
    assert.equal(count("GET"), 1)
    rooms[0].status("connected")
    await Promise.resolve()
    assert.equal(count("GET"), 1, "connecting right after initial read does not fire a second GET")

    hold.POST = later()
    const first = agent.send({ body: "One", comments: [], requestId: REQUEST }, [])
    rooms[0].notify({ type: "agent", sent: "m1" })
    hold.POST.resolve({ message: stored("m1", "One"), status: { status: "sent", at: 2 } })
    await first
    assert.equal(count("GET"), 1, "own send notice arriving during POST does not refetch")

    rooms[0].notify({ type: "agent", sent: "m1" })
    await Promise.resolve()
    assert.equal(count("GET"), 2, "an unexpected repeat after consumption still refreshes")

    hold.POST = later()
    const second = agent.send({ body: "Two", comments: [], requestId: "other-req" }, [])
    server = conversationOf([stored("m1", "One"), stored("m2", "Two")], {
      m1: { status: "delivered", at: 3 },
      m2: { status: "sent", at: 4 },
    })
    rooms[0].notify({ type: "agent" })
    hold.POST.resolve({ message: stored("m2", "Two"), status: { status: "sent", at: 4 } })
    await second
    await vi.waitFor(() => assert.equal(agent.conversation.value.statuses.m1.status, "delivered"))
    assert.equal(count("GET"), 3, "non-self notice during POST triggers catch-up once POST ends")
  } finally {
    scope.stop()
  }
})

test("rendering on the server does not join the room or read the conversation", async () => {
  realtime = true
  const source = readFileSync(new URL("../../app/composables/useAgentConversation.ts", import.meta.url), "utf8")
  const { outputText } = transpileModule(source.replaceAll("import.meta.server", "true"), {
    compilerOptions: { module: ModuleKind.CommonJS },
  })
  const exports = {}
  new Function("require", "exports", outputText)(() => ({ connectRealtimeNotices: connect }), exports)
  vue.effectScope().run(() =>
    exports.useAgentConversation(
      "card",
      () => true,
      () => AUTHOR,
    ),
  )
  await Promise.resolve()
  assert.equal(connect.mock.calls.length, 0)
  assert.equal(calls.length, 0)
})
