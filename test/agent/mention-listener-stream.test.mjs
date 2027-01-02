// The listener on events/stream, against a simulated Drop that holds its streams open. No real session is contacted.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { fileStore } from "../../scripts/inbox.mjs"
import { listen, newKey, sessionStore } from "../../scripts/mentions.mjs"

const EVENTS = "io.modelcontextprotocol/events"
const SUBSCRIPTION = "io.modelcontextprotocol/subscriptionId"
const ORIGIN = "https://drop.example"
const SESSION = "01a29a47-a599-7580-a514-c4949ed8ca42"
const MINUTE = 60_000

let root
let env
let store
let key
let drop
let running
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drop-stream-"))
  env = { XDG_CONFIG_HOME: root, DROP_URL: ORIGIN }
  store = sessionStore(env)
  key = bind()
  drop = simulatedDrop()
  running = []
})
afterEach(async () => {
  await Promise.all(running.map((one) => one.stop()))
  rmSync(root, { recursive: true, force: true })
})

const bind = (pair = newKey(), session = SESSION) => {
  store.saveSecret(session, pair)
  store.set({ agent: "codex", session, cwd: root, origin: ORIGIN, key: pair.key })
  return pair.key
}
const signIn = () =>
  fileStore(env).set(ORIGIN, { accessToken: "saved-sign-in", clientId: "client", expiresAt: Date.now() + 60 * MINUTE })
const until = (check) => vi.waitUntil(check, { timeout: 5000, interval: 5 })
/** Long enough for the listener to act on what it was sent. */
const quiet = () => sleep(120)

function simulatedDrop() {
  const encoder = new TextEncoder()
  const drop = {
    now: Date.UTC(2026, 11, 21),
    delivery: ["push", "poll"],
    heartbeatMs: 30_000,
    requests: [],
    streams: [],
    pending: new Map(),
    log: [],
    count: (method) => drop.requests.filter((one) => one.method === method).length,
    get live() {
      return drop.streams.filter((one) => one.open)
    },
    mention(id, { claimed = false, wake, to = key, silent } = {}) {
      drop.log.push({ id, key: to })
      drop.pending.set(id, { id, key: to, claimed, wake, eventId: `${id}:${drop.log.length}` })
      if (!silent) for (const one of drop.live) if (one.key === to) one.event(id, drop.log.length)
    },
  }
  function open({ id, params }) {
    const stream = { id, key: params.arguments.key, cursor: params.cursor, open: true }
    const body = new ReadableStream({
      start(controller) {
        stream.raw = (bytes) => controller.enqueue(typeof bytes === "string" ? encoder.encode(bytes) : bytes)
        stream.end = (how = "close", error) => {
          stream.open = false
          controller[how](error)
        }
      },
      cancel() {
        stream.open = false
      },
    })
    const frame = (message) => `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", ...message })}\n\n`
    stream.text = (type, more, subscription = id) =>
      frame({ method: `notifications/events/${type}`, params: { ...more, _meta: { [SUBSCRIPTION]: subscription } } })
    stream.send = (...args) => stream.raw(stream.text(...args))
    stream.occurrence = (delivery, seq) => ({
      eventId: `${delivery}:${seq}`,
      name: "agent.mentioned",
      timestamp: new Date(drop.now).toISOString(),
      data: { delivery },
      cursor: String(seq),
    })
    stream.event = (delivery, seq) => stream.send("event", stream.occurrence(delivery, seq))
    stream.finish = () => {
      stream.raw(frame({ id, result: { resultType: "complete" } }))
      stream.end()
    }
    drop.streams.push(stream)
    const from = params.cursor === null ? drop.log.length : Number(params.cursor)
    stream.send("active", { cursor: String(from), truncated: false, heartbeatMs: drop.heartbeatMs })
    drop.log.slice(from).forEach((entry, index) => {
      if (entry.key === stream.key && drop.pending.has(entry.id)) stream.event(entry.id, from + index + 1)
    })
    return new Response(body, { headers: { "content-type": "text/event-stream" } })
  }
  drop.fetch = async (url, { headers, body }) => {
    const message = JSON.parse(body)
    const { method, params } = message
    const binding = store.list().find(({ key }) => key === params.arguments?.key)
    const secret = binding ? store.secret(binding) : undefined
    if (params.arguments) {
      assert.equal(String(url), `${ORIGIN}${secret ? "/mcp/events" : "/mcp"}`)
      assert.equal(headers.authorization, `Bearer ${secret ?? "saved-sign-in"}`)
    }
    assert.equal(headers["mcp-method"], method)
    assert.equal(headers["mcp-name"], params.name)
    drop.requests.push(message)
    const failed = await drop.fail?.(message)
    if (failed) return failed
    if (method === "events/stream") return open(message)
    const answers = {
      "server/discover": () => ({ capabilities: { extensions: { [EVENTS]: {} } } }),
      "events/list": () => ({ events: [{ name: "agent.mentioned", delivery: drop.delivery }] }),
      "events/poll": () => ({
        events: [...drop.pending.values()]
          .filter((one) => one.key === params.arguments.key && one.wake !== false)
          .map(({ id, eventId, claimed }) => ({ eventId, data: { delivery: id, ...(claimed ? { claimed } : {}) } })),
        cursor: "0",
        hasMore: false,
        nextPollMs: 10_000,
      }),
    }
    return Response.json({ jsonrpc: "2.0", id: message.id, result: answers[method]() })
  }
  return drop
}

/** Ends once `drop.now` has moved on by `ms`, however long that takes. */
async function onClock(ms, signal) {
  const end = drop.now + ms
  while (drop.now < end && !signal.aborted) await sleep(2)
}

/** Starts a listener whose pauses are cut to a few milliseconds. Its clock is `drop.now`. */
function start({ wake = async () => ({}), pause } = {}) {
  const stop = new AbortController()
  const self = { lines: [], delays: [], reconnects: [], wakes: [] }
  const done = listen({
    env,
    fetch: drop.fetch,
    store,
    signal: stop.signal,
    log: (_, text) => self.lines.push(text),
    wake: async (binding) => {
      const result = await wake(binding)
      if (!result.waiting) self.wakes.push(binding.key)
      return result
    },
    now: () => drop.now,
    wait(ms, signal) {
      if (signal === stop.signal && ms !== 2000) self.reconnects.push(ms)
      if (ms !== 2000) self.delays.push(ms)
      if (pause && ms !== 2000) return pause(ms, signal)
      return sleep(Math.min(ms, 10), undefined, { signal }).catch(() => {})
    },
  })
  self.stop = () => {
    stop.abort()
    return done
  }
  running.push(self)
  return self
}
const opened = (count = 1) => until(() => drop.streams.length >= count && drop.streams.at(-1).open)
const woke = (listener, count) => until(() => listener.wakes.length === count)
const cursor = () => store.state(store.get(SESSION)).cursor

test("sessions starting together discover delivery once and keep separate streams", async () => {
  const other = bind(newKey(), crypto.randomUUID())
  drop.mention("only theirs", { to: other })
  const listener = start()
  await opened(2)
  await woke(listener, 1)
  assert.deepEqual(listener.wakes, [other])
  assert.deepEqual(new Set(drop.live.map((stream) => stream.key)), new Set([key, other]))
  assert.equal(drop.count("server/discover"), 1)
  assert.equal(drop.count("events/list"), 1)
})

test("a session whose sign-in no longer works doesn't hold back one with its own key", async () => {
  const session = "00000000-0000-4000-8000-000000000000"
  store.set({ agent: "codex", session, cwd: root, origin: ORIGIN, key: newKey().key })
  assert.equal(store.list()[0].session, session)
  drop.mention("d1")
  const listener = start()
  await woke(listener, 1)
  assert.deepEqual(listener.wakes, [key])
})

test("a failed discovery is retried and a later session discovers delivery again", async () => {
  drop.fail = ({ method }) => {
    if (method === "server/discover" && drop.count(method) === 1) throw new Error("offline")
  }
  start()
  await opened()
  bind(newKey(), crypto.randomUUID())
  await opened(2)
  assert.equal(drop.count("server/discover"), 3)
  assert.equal(drop.count("events/list"), 2)
})

for (const delivery of [["push", "poll"], ["push"]])
  test(`a mention wakes the session over the open stream when Drop offers ${delivery.join(" and ")}`, async () => {
    drop.delivery = delivery
    const listener = start()
    await opened()
    await until(() => cursor() === "0")
    drop.mention("d1")
    await woke(listener, 1)
    assert.equal(drop.live.length, 1)
    await until(() => cursor() === "1")
    await quiet()
    assert.equal(listener.wakes.length, 1)
    assert.equal(drop.count("events/poll"), 2)
    assert.deepEqual(listener.lines, ["Woke it for 1 mention."])
  })

test("messages arrive whole however the stream is cut, and another subscription's are ignored", async () => {
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  const [live] = drop.streams
  live.send("event", live.occurrence("theirs", 9), "another")
  live.raw(": a comment\r\n\r\n")
  await quiet()
  assert.equal(cursor(), "0")
  drop.mention("d1", { silent: true })
  const more = { ...live.occurrence("d1", 1), note: "añadido 🎉" }
  const text = live.text("event", more).replaceAll("\n", "\r\n")
  for (const byte of new TextEncoder().encode(text)) live.raw(Uint8Array.of(byte))
  await woke(listener, 1)
  await until(() => cursor() === "1")
})

test("a quiet stream saves the heartbeat's cursor without listing, and the pending list is read again every five minutes", async () => {
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  drop.streams[0].send("heartbeat", { cursor: "42" })
  await until(() => cursor() === "42")
  assert.equal(drop.count("events/poll"), 1)
  drop.mention("restored", { silent: true })
  await quiet()
  assert.equal(listener.wakes.length, 0)
  drop.now += 6 * MINUTE
  await woke(listener, 1)
  assert.equal(drop.streams.length, 1)
})

test("mentions left while the listener was off, and several at once, take one wake", async () => {
  const first = start()
  await opened()
  await until(() => cursor() === "0")
  await first.stop()
  assert.equal(drop.live.length, 0)
  for (let index = 0; index < 20; index++) drop.mention(`d${index}`)
  const second = start()
  await woke(second, 1)
  await until(() => cursor() === "20")
  assert.equal(drop.streams[1].cursor, "0")
  await second.stop()
  const third = start()
  await opened(3)
  await quiet()
  assert.equal(drop.streams[2].cursor, "20")
  assert.equal(third.wakes.length, 0)
})

test("comments left one after another take one wake, once they pause", async () => {
  const listener = start({ pause: onClock })
  await opened()
  drop.now += 1000
  await until(() => cursor() === "0")
  for (let index = 1; index <= 7; index++) {
    drop.mention(`d${index}`)
    await quiet()
    drop.now += 12_000
    await quiet()
    assert.equal(listener.wakes.length, 0)
  }
  drop.now += 8000
  await woke(listener, 1)
  assert.deepEqual(listener.lines, ["Woke it for 7 mentions."])
})

test("comments that never pause still wake the session after 90 seconds", async () => {
  const listener = start({ pause: onClock })
  await opened()
  drop.now += 1000
  await until(() => cursor() === "0")
  for (let index = 0; index < 6; index++) {
    drop.mention(`d${index}`)
    await quiet()
    assert.equal(listener.wakes.length, 0)
    drop.now += 15_000
  }
  await woke(listener, 1)
  assert.deepEqual(listener.lines, ["Woke it for 6 mentions."])
})

for (const named of [true, false])
  test(`an event that trails the pending list does not wake again, on a Drop that ${named ? "names" : "leaves out"} it there`, async () => {
    drop.named = named
    const listener = start()
    await opened()
    await until(() => cursor() === "0")
    drop.mention("d2", { silent: true })
    drop.mention("d1")
    await woke(listener, 1)
    drop.streams[0].event("d2", 1)
    await quiet()
    assert.equal(listener.wakes.length, 1)
    // The same delivery, renewed.
    drop.mention("d2")
    await woke(listener, 2)
  })

test("a delivery that is claimed, or that may not wake the session, does not", async () => {
  const listener = start()
  await opened()
  drop.mention("claimed", { claimed: true })
  drop.mention("stranger", { wake: false })
  await until(() => cursor() === "2")
  assert.equal(listener.wakes.length, 0)
  drop.now += 16 * MINUTE
  drop.pending.get("claimed").claimed = false
  await woke(listener, 1)
})

test("two listeners hold a stream each and wake the session once per mention", async () => {
  const both = [start(), start()]
  await until(() => drop.live.length === 2)
  drop.mention("d1")
  await until(() => both[0].wakes.length + both[1].wakes.length === 1)
  await quiet()
  drop.mention("d2")
  await quiet()
  assert.equal(both[0].wakes.length + both[1].wakes.length, 2)
})

test("a busy session is tried again on the same stream, and its cursor waits with it", async () => {
  let busy = true
  const listener = start({ wake: async () => (busy ? { waiting: "The session is open" } : {}) })
  await opened()
  await until(() => cursor() === "0")
  drop.mention("d1")
  await until(() => listener.lines.length)
  drop.streams[0].send("heartbeat", { cursor: "5" })
  await quiet()
  assert.equal(cursor(), "0")
  assert.ok(listener.delays.some((ms) => ms > 29_000 && ms <= 30_000))
  busy = false
  await woke(listener, 1)
  await until(() => cursor() === "5")
  assert.equal(drop.streams.length, 1)
  assert.deepEqual(listener.lines, ["The session is open", "Woke it for 1 mention."])
})

for (const cut of ["close", "error"]) {
  test(`a busy session waits before listing and waking again after a stream ${cut}`, async () => {
    let attempts = 0
    const listener = start({
      wake: async () => {
        if (++attempts === 1) {
          if (cut === "close") drop.streams[0].finish()
          else drop.streams[0].end("error", new Error("offline"))
          drop.mention("d2")
          return { waiting: "The session is open" }
        }
        return {}
      },
    })
    await until(() => cursor() === "0")
    drop.mention("d1")
    await until(() => cursor() === "2")
    assert.equal(attempts, 2)
    assert.equal(drop.count("events/poll"), 3)
    assert.equal(drop.streams[1].cursor, "0")
    assert.deepEqual(listener.reconnects, [30_000])
    assert.equal(listener.lines.at(-1), "Woke it for 2 mentions.")
  })
}

test("a stream that ends normally is reopened from its last cursor after a short random pause", async () => {
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  drop.streams[0].send("heartbeat", { cursor: "0" })
  drop.streams[0].finish()
  drop.mention("d1")
  await woke(listener, 1)
  assert.equal(drop.streams[1].cursor, "0")
  assert.ok(listener.delays.some((ms) => ms >= 1000 && ms <= 3000))
  assert.deepEqual(listener.lines, ["Woke it for 1 mention."])
})

test("streams that end right after their messages still wake the session, once, and a busy one waits", async () => {
  let busy = true
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  await listener.stop()
  const { fetch } = drop
  drop.fetch = async (url, init) => {
    const response = await fetch(url, init)
    if (init.headers["mcp-method"] === "events/stream") drop.streams.at(-1).finish()
    return response
  }
  drop.mention("d1")
  const next = start({ wake: async () => (busy ? { waiting: "The session is open" } : {}) })
  await until(() => next.delays.includes(30_000))
  assert.equal(cursor(), "0")
  busy = false
  await woke(next, 1)
  await until(() => cursor() === "1")
  await quiet()
  assert.equal(next.wakes.length, 1)
})

test("a busy wake at stream completion survives a preceding error notification", async () => {
  const listener = start({ wake: async () => ({ waiting: "The session is open" }) })
  await until(() => cursor() === "0")
  const [live] = drop.streams
  drop.mention("d1")
  live.send("error", { error: { code: -32603, message: "Could not check" } })
  live.finish()
  await until(() => listener.reconnects.length > 0)
  assert.equal(listener.reconnects[0], 30_000)
  assert.equal(cursor(), "0")
})

test("an error notification keeps the stream, and an ending after it backs off", async () => {
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  const [live] = drop.streams
  live.send("error", { error: { code: -32603, message: "Could not check" } })
  drop.mention("d1")
  await woke(listener, 1)
  assert.equal(drop.streams.length, 1)
  const random = vi.spyOn(Math, "random").mockReturnValue(0)
  try {
    live.send("error", { error: { code: -32603, message: "Could not check" } })
    live.finish()
    await opened(2)
    assert.match(listener.lines.at(-1), /could not check for mentions/)
    assert.ok(listener.delays.includes(5000))
  } finally {
    random.mockRestore()
  }
})

test("a dropped connection and one without heartbeats are reopened, waiting longer each time", async () => {
  drop.heartbeatMs = 30
  const listener = start()
  await opened(4)
  assert.equal(listener.lines[0], "Drop stopped sending on the stream.")
  const waits = listener.delays.filter((ms) => ms > 2000 && ms < 250_000)
  for (const [index, ms] of waits.slice(0, 3).entries())
    assert.ok(ms >= 2500 * 2 ** index && ms <= 5000 * 2 ** index, `${ms}`)
  drop.heartbeatMs = 30_000
  await until(() => drop.streams.at(-1).open)
  drop.streams.at(-1).end("error", new TypeError("terminated"))
  drop.mention("d1")
  await woke(listener, 1)
})

test("a wake that fails keeps the mention and never prints the key or token", async () => {
  let fails = 2
  const wake = async () => {
    if (fails-- > 0) throw new Error(`codex queue failed for ${key}`)
    return {}
  }
  const listener = start({ wake })
  await opened()
  await until(() => cursor() === "0")
  drop.mention("d1")
  await woke(listener, 1)
  assert.equal(drop.streams[2].cursor, "0")
  await until(() => drop.live.length === 1)
  drop.streams.at(-1).raw(`data: ${key} is not JSON\n\n`)
  await until(() => listener.lines.length === 3)
  assert.deepEqual(listener.lines, [
    "codex queue failed for [key]",
    "Woke it for 1 mention.",
    "Drop sent something unreadable on the stream.",
  ])
})

test("a session Drop doesn't know yet, or no longer, is tried again within a minute and says so once", async () => {
  let known = false
  drop.fail = ({ id, method }) =>
    method === "events/stream" &&
    !known &&
    Response.json({ jsonrpc: "2.0", id, error: { code: -32024, message: "Unknown" } }, { status: 403 })
  const listener = start()
  await until(() => drop.count("events/stream") === 8)
  known = true
  await opened()
  assert.ok(listener.reconnects.every((ms) => ms <= 60_000))
  assert.deepEqual(
    listener.lines.map((line) => line.slice(0, 36)),
    ["Drop has no connected agent for this"],
  )
  assert.equal(drop.count("server/discover"), 1)
  drop.streams[0].send("terminated", { error: { code: -32024, message: "Forbidden" } })
  drop.streams[0].end()
  await opened(2)
  drop.mention("d1")
  await woke(listener, 1)
})

test("a session an older version connected keeps its key and listens with the saved sign-in", async () => {
  key = crypto.randomUUID()
  store.set({ ...store.get(SESSION), key })
  const listener = start()
  await until(() => listener.lines.length === 1)
  assert.match(listener.lines[0], /Not signed in/)
  assert.equal(drop.requests.length, 0)
  signIn()
  await opened()
  drop.mention("d1")
  await woke(listener, 1)
})

test("a Drop that stops offering streams is polled", async () => {
  start()
  await opened()
  drop.delivery = ["poll"]
  drop.fail = ({ id, method }) =>
    method === "events/stream" &&
    Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }, { status: 404 })
  drop.streams[0].finish()
  await until(() => drop.count("events/poll"))
})

test("another key, a disconnect and a shutdown each close the stream at once", async () => {
  const listener = start()
  await opened()
  const old = key
  const next = newKey()
  key = bind(next)
  await until(() => drop.live.length === 1 && drop.live[0].key === key)
  drop.mention("old", { to: old })
  drop.mention("new")
  await woke(listener, 1)
  assert.deepEqual(listener.wakes, [key])

  await store.remove(SESSION)
  await until(() => drop.live.length === 0)
  bind(next)
  await until(() => drop.live.length === 1)
  const stopped = Date.now()
  await listener.stop()
  assert.ok(Date.now() - stopped < 500)
  assert.equal(drop.live.length, 0)
  assert.ok(!listener.lines.some((line) => /abort/i.test(line)))
})

test("a session disconnected while its list is read is not woken", async () => {
  const listener = start()
  await opened()
  await until(() => cursor() === "0")
  /** @type {Promise<void> | undefined} */
  let removed
  drop.fail = ({ method }) => {
    if (method === "events/poll") removed ??= store.remove(SESSION)
  }
  drop.mention("d1")
  await until(() => Boolean(removed))
  await removed
  await until(() => drop.live.length === 0)
  assert.equal(listener.wakes.length, 0)
})

test("a listener stopped while the list is read wakes nothing, and the next one does", async () => {
  const first = start()
  await opened()
  await until(() => cursor() === "0")
  /** @type {Promise<void> | undefined} */
  let stopped
  drop.fail = ({ method }) => {
    if (method === "events/poll") stopped ??= first.stop()
  }
  drop.mention("d1")
  await until(() => Boolean(stopped))
  await stopped
  assert.equal(first.wakes.length, 0)
  drop.fail = undefined
  await woke(start(), 1)
})
