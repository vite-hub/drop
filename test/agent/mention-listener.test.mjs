// The listener against a simulated Drop and stand-in `codex` and `claude` programs. No real session is contacted.
import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { withLock } from "../../scripts/inbox.mjs"
import { channel, commandWaker, listen, run, sessionStore, wakeMessage } from "../../scripts/mentions.mjs"

const EVENTS = "io.modelcontextprotocol/events"
const ORIGIN = "https://drop.example"
const TOKEN = "secret-token-value"
const CODEX = "01a29a47-a599-7580-a514-c4949ed8ca42"
const CLAUDE = "11111111-1111-4111-8111-111111111111"
const MINUTE = 60_000

let root
let env
let store
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drop-mentions-"))
  mkdirSync(join(root, "bin"))
  mkdirSync(join(root, "work"))
  mkdirSync(join(root, "claude/projects/work"), { recursive: true })
  writeFileSync(join(root, `claude/projects/work/${CLAUDE}.jsonl`), "{}\n")
  env = {
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    HOME: root,
    XDG_CONFIG_HOME: join(root, "config"),
    CLAUDE_CONFIG_DIR: join(root, "claude"),
    DROP_URL: ORIGIN,
    DROP_TOKEN: TOKEN,
  }
  store = sessionStore(env)
  for (const name of ["codex", "claude"]) program(name, [])
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A stand-in program. It records each call and gives the first answer whose `when` starts the arguments. */
function program(name, answers) {
  writeFileSync(join(root, `${name}.json`), JSON.stringify(answers))
  const path = join(root, "bin", name)
  writeFileSync(
    path,
    `#!${process.execPath}
const fs = require("node:fs")
const args = process.argv.slice(2)
const { DROP_TOKEN, CLAUDE_CONFIG_DIR } = process.env
fs.appendFileSync(${JSON.stringify(join(root, "calls"))}, JSON.stringify({ name: ${JSON.stringify(name)}, args, cwd: process.cwd(), DROP_TOKEN, CLAUDE_CONFIG_DIR }) + "\\n")
const file = ${JSON.stringify(join(root, `${name}.json`))}
const answers = JSON.parse(fs.readFileSync(file, "utf8"))
const at = answers.findIndex((one) => one.when.every((word, index) => args[index] === word))
const { out = "", err = "", code = 0, once } = answers[at] ?? {}
if (once) fs.writeFileSync(file, JSON.stringify(answers.filter((_, index) => index !== at)))
process.stdout.write(out)
process.stderr.write(err)
process.exitCode = code
`,
  )
  chmodSync(path, 0o755)
}

const calls = () =>
  existsSync(join(root, "calls"))
    ? readFileSync(join(root, "calls"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : []
const wakes = () => calls().filter(({ args }) => args[0] === "queue" || args[0] === "--resume")

const agents = (...entries) => ({ when: ["agents"], out: JSON.stringify(entries) })
const backgrounded = { when: ["--resume"], out: `backgrounded · ${CLAUDE.slice(0, 8)}\n` }

/** Drop's side of the wire: strict about the headers and metadata MCP asks for, with one queue per key. */
function simulatedDrop() {
  const drop = {
    now: Date.UTC(2026, 11, 21),
    requests: [],
    registered: [],
    log: [],
    pending: new Map(),
    fail: undefined,
    offered: true,
    pageSize: 100,
    oldest: 0,
    mention(key, id, { claimed = false } = {}) {
      drop.pending.set(id, { id, key, claimed })
      drop.log.push({ key, id })
    },
  }
  const methods = {
    "server/discover": () => ({ capabilities: { extensions: drop.offered ? { [EVENTS]: {} } : {} } }),
    "events/list": () => ({ events: [{ name: "agent.mentioned", delivery: ["poll"] }] }),
    "events/poll": ({ name, arguments: { key }, cursor }) => {
      assert.equal(name, "agent.mentioned")
      const head = String(drop.log.length)
      if (cursor === null) return { events: [], cursor: head, truncated: false, hasMore: false, nextPollMs: 10_000 }
      const truncated = Number(cursor) < drop.oldest
      const from = truncated ? drop.log.length : Number(cursor)
      const page = drop.log.slice(from, from + drop.pageSize)
      return {
        events: page
          .map((entry, index) => ({ ...entry, seq: from + index }))
          .filter((entry) => entry.key === key && drop.pending.has(entry.id))
          .map(({ id, seq }) => ({
            eventId: `${id}:${seq}`,
            name,
            timestamp: new Date(drop.now).toISOString(),
            data: { delivery: id },
          })),
        cursor: String(from + page.length),
        truncated,
        hasMore: from + page.length < drop.log.length,
        nextPollMs: 10_000,
      }
    },
    "tools/call": ({ name, arguments: input }) => {
      assert.equal(name, "agent_mentions")
      if (input.id) drop.registered.push(input)
      const pending = [...drop.pending.values()].filter((one) => one.key === input.key)
      const structuredContent = { agents: [], pending: pending.map(({ id, claimed }) => ({ id, claimed })) }
      return { content: [{ type: "text", text: "" }], structuredContent }
    },
  }
  drop.fetch = async (url, { method, headers, body }) => {
    const message = JSON.parse(body)
    assert.equal(String(url), `${ORIGIN}/mcp`)
    assert.equal(method, "POST")
    assert.equal(headers.authorization, `Bearer ${TOKEN}`)
    assert.equal(headers["mcp-method"], message.method)
    assert.equal(headers["mcp-name"], message.params.name)
    const meta = message.params._meta
    assert.equal(headers["mcp-protocol-version"], meta["io.modelcontextprotocol/protocolVersion"])
    assert.deepEqual(meta["io.modelcontextprotocol/clientCapabilities"].extensions, { [EVENTS]: {} })
    drop.requests.push(message)
    const failed = drop.fail?.(message)
    if (failed) return failed
    const answer = JSON.stringify({ jsonrpc: "2.0", id: message.id, result: methods[message.method](message.params) })
    return drop.stream
      ? new Response(`event: message\ndata: ${answer}\n\n`, { headers: { "content-type": "text/event-stream" } })
      : new Response(answer)
  }
  return drop
}

const mentions = (argv, options = {}) => {
  const lines = []
  return run(argv, { env, out: (text) => lines.push(text), err: (text) => lines.push(text), ...options }).then(() =>
    lines.join("\n"),
  )
}

async function connect(drop, agent = "codex", session = agent === "codex" ? CODEX : CLAUDE, extra = []) {
  await mentions(["connect", agent, session, "--cwd", join(root, "work"), ...extra], { fetch: drop.fetch })
  return store.get(session).key
}

/** Runs the listener on a simulated clock. Each `steps` entry runs when every session waits for its next poll. */
async function listening(drop, steps, options = {}) {
  const stop = new AbortController()
  const lines = []
  const delays = []
  let turn = 0
  const wait = async (ms) => {
    if (ms === 2000) return new Promise((done) => setTimeout(done, 5))
    delays.push(ms)
    drop.now += ms
    const step = steps[turn++]
    if (step) await step()
    else stop.abort()
  }
  await listen({
    env,
    fetch: drop.fetch,
    store,
    signal: stop.signal,
    log: (session, text) => lines.push(`${session} ${text}`),
    wake: commandWaker({ env, store }),
    now: () => drop.now,
    wait,
    ...options,
  })
  return { lines, delays }
}
const nothing = () => {}
const later = (drop, minutes) => () => {
  drop.now += minutes * MINUTE
}

const running = { when: ["app-server", "daemon", "version"], out: '{"status":"running"}' }

test("connect registers the session on its drops and keeps the key in a private file", async () => {
  const drop = simulatedDrop()
  const said = await mentions(["connect", "--cwd", join(root, "work"), "--drop", "doc", "--drop", "plan"], {
    fetch: drop.fetch,
    env: { ...env, CLAUDE_CODE_SESSION_ID: CLAUDE },
  })
  const { key, ...binding } = store.get(CLAUDE)
  assert.deepEqual(binding, {
    agent: "claude",
    session: CLAUDE,
    cwd: join(root, "work"),
    home: join(root, "claude"),
    origin: ORIGIN,
  })
  assert.deepEqual(drop.registered, [
    { key, id: "doc", agent: { harness: "Claude Code" } },
    { key, id: "plan", agent: { harness: "Claude Code" } },
  ])
  assert.equal(statSync(store.file(CLAUDE)).mode & 0o777, 0o600)
  assert.ok(!said.includes(key) && !said.includes(TOKEN))

  await connect(drop, "claude")
  assert.equal(store.get(CLAUDE).key, key)
  const own = crypto.randomUUID()
  await mentions(["connect", "codex", CODEX, "--key-stdin"], { fetch: drop.fetch, stdin: async () => `${own}\n` })
  assert.equal(store.get(CODEX).key, own)
  const reuse = mentions(["connect", "claude", CLAUDE, "--key-stdin"], { fetch: drop.fetch, stdin: async () => own })
  await assert.rejects(reuse, /Each session needs its own/)
  await assert.rejects(mentions(["connect"], { fetch: drop.fetch }), /Name the session/)
  await mentions(["disconnect", CODEX])
  assert.equal(await mentions(["list"]), `claude ${CLAUDE}  ${join(root, "work")}  ${ORIGIN}`)
})

test("a mention queues one fixed message in the Codex session, with no key, token or message text", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  drop.stream = true
  const key = await connect(drop)
  const { lines, delays } = await listening(drop, [() => drop.mention(key, "d1"), nothing, nothing])
  const [version, queue, ...rest] = calls()
  assert.deepEqual(version.args, ["app-server", "daemon", "version"])
  assert.deepEqual(queue.args, ["queue", "--thread", CODEX, "--message", wakeMessage(store.file(CODEX)), "--resume"])
  assert.equal(queue.cwd, join(root, "work"))
  assert.equal(queue.DROP_TOKEN, undefined)
  assert.deepEqual(rest, [])
  assert.deepEqual(delays, [10_000, 10_000, 10_000, 10_000])
  const visible = JSON.stringify([calls(), lines])
  for (const secret of [key, TOKEN, "d1"]) assert.ok(!visible.includes(secret))
})

test("mentions left while the listener was off wake the session once, also after another restart", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  drop.mention(key, "d1")
  drop.mention(key, "d2")
  await listening(drop, [nothing])
  assert.equal(wakes().length, 1)
  await listening(drop, [nothing])
  assert.equal(wakes().length, 1)
  drop.mention(key, "d3")
  await listening(drop, [nothing])
  assert.equal(wakes().length, 2)
})

test("a mention that arrives while the session's list is read is covered by the same wake", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  drop.mention(key, "d1")
  const { fetch } = drop
  drop.fetch = async (url, init) => {
    const response = await fetch(url, init)
    if (init.headers["mcp-method"] === "tools/call" && !drop.pending.has("d2")) drop.mention(key, "d2")
    return response
  }
  // Past the five-minute recheck and short of a claim's lease.
  await listening(drop, [nothing, later(drop, 6), later(drop, 6), nothing])
  assert.equal(wakes().length, 1)
})

test("each session wakes only for its own key", async () => {
  program("codex", [running])
  program("claude", [agents(), backgrounded])
  const drop = simulatedDrop()
  await connect(drop)
  const key = await connect(drop, "claude")
  drop.mention(key, "d1")
  drop.mention(crypto.randomUUID(), "stranger")
  await listening(drop, [nothing, nothing, nothing])
  assert.deepEqual(
    wakes().map(({ name, args, CLAUDE_CONFIG_DIR }) => [name, args, CLAUDE_CONFIG_DIR]),
    [["claude", ["--resume", CLAUDE, "--bg", wakeMessage(store.file(CLAUDE))], join(root, "claude")]],
  )
})

test("a truncated cursor reads the pending list again, and a long backlog is drained without waiting", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  const lose = () => {
    drop.mention(key, "lost")
    drop.oldest = drop.log.length
  }
  await listening(drop, [lose, nothing])
  assert.equal(wakes().length, 1)

  drop.pageSize = 2
  const backlog = () => {
    for (let index = 0; index < 7; index++) drop.mention(key, `more${index}`)
    drop.requests.length = 0
  }
  await listening(drop, [backlog, nothing])
  assert.equal(wakes().length, 2)
  assert.ok(drop.requests.filter(({ method }) => method === "events/poll").length >= 4)
})

test("a delivery nobody finished wakes the session again after its claim runs out, a limited number of times", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  drop.mention(key, "d1", { claimed: true })
  await listening(drop, [nothing, later(drop, 10), nothing])
  assert.equal(wakes().length, 0)
  drop.pending.get("d1").claimed = false
  await listening(drop, [nothing, later(drop, 7), later(drop, 7), nothing])
  assert.equal(wakes().length, 1)
  await listening(drop, [nothing, later(drop, 6), nothing])
  assert.equal(wakes().length, 2)
  drop.now += 40 * 24 * 60 * MINUTE
  for (let start = 0; start < 6; start++) {
    await listening(drop, [])
    drop.now += 24 * 60 * MINUTE
  }
  assert.equal(wakes().length, 5)
  drop.mention(key, "d1")
  await listening(drop, [nothing])
  assert.equal(wakes().length, 6)
})

test("failures back off, keep the mention and never print a secret", async () => {
  program("codex", [running, { when: ["queue"], code: 1, err: "Error: no rollout found\n", once: true }])
  const drop = simulatedDrop()
  const key = await connect(drop)
  drop.mention(key, "d1")
  let down = 3
  drop.fail = ({ method }) => {
    if (method !== "events/poll" || !down) return
    down--
    if (down === 2) throw new TypeError("fetch failed")
    return down
      ? new Response("<h1>Bad gateway</h1>", { status: 502 })
      : Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: `Bad key ${key}\u001b[31m` } })
  }
  const { lines, delays } = await listening(drop, [nothing, nothing, nothing, nothing])
  assert.deepEqual(delays, [5000, 10_000, 20_000, 40_000, 10_000])
  assert.deepEqual(
    lines.map((line) => line.slice(CODEX.length + 1)),
    [
      "fetch failed",
      "Drop answered 502 to events/poll.",
      "Drop refused events/poll: Bad key [key]",
      "codex queue failed (1): Error: no rollout found",
      "Woke it for 1 mention.",
    ],
  )
  assert.equal(wakes().length, 2)

  drop.offered = false
  const { lines: refused } = await listening(drop, [])
  assert.match(refused[0], /does not offer MCP Events/)
})

test("Codex is not sent the message twice when it queued it but could not resume, nor at all without its server", async () => {
  program("codex", [{ when: ["app-server"], code: 1, err: "Error: failed to connect\n" }])
  const drop = simulatedDrop()
  const key = await connect(drop)
  drop.mention(key, "d1")
  const off = await listening(drop, [nothing])
  assert.match(off.lines[0], /codex app-server --listen/)
  assert.equal(off.lines.length, 1)
  assert.equal(wakes().length, 0)

  program("codex", [running, { when: ["queue"], err: "Warning: message was queued, but could not resume thread\n" }])
  const queued = await listening(drop, [nothing, nothing])
  assert.match(queued.lines.join("\n"), /It runs when the session opens/)
  assert.equal(wakes().length, 1)
})

test("an open Claude Code session is never copied, and wakes when it closes", async () => {
  const open = { sessionId: CLAUDE, pid: 7, kind: "interactive", status: "idle" }
  program("claude", [agents(open), backgrounded])
  const drop = simulatedDrop()
  const key = await connect(drop, "claude")
  drop.mention(key, "d1")
  const close = () => program("claude", [agents(), backgrounded])
  const { lines, delays } = await listening(drop, [nothing, close, nothing])
  assert.deepEqual(delays.slice(0, 2), [30_000, 30_000])
  assert.match(lines[0], /The session is open/)
  assert.equal(wakes().length, 1)
})

test("a copy Claude Code starts in a race is stopped and the mention waits", async () => {
  const copy = { when: ["--resume"], out: "backgrounded · 8aca8029\n", err: "note: started a copy\n", once: true }
  program("claude", [agents(), copy, backgrounded])
  const drop = simulatedDrop()
  drop.mention(await connect(drop, "claude"), "d1")
  await listening(drop, [nothing, nothing])
  assert.deepEqual(
    calls().map(({ args }) => args.slice(0, 2)),
    [
      ["agents", "--json"],
      ["--resume", CLAUDE],
      ["stop", "8aca8029"],
      ["agents", "--json"],
      ["--resume", CLAUDE],
      ["agents", "--json"],
    ],
  )
})

test("the background session the listener woke is woken again once its turn is over", async () => {
  const turn = (pid, state, status) => ({ sessionId: CLAUDE, id: "11111111", pid, kind: "background", state, status })
  const once = (entry) => ({ ...agents(...entry), once: true })
  program("claude", [once([]), agents(turn(7, "working", "busy")), backgrounded])
  const drop = simulatedDrop()
  const key = await connect(drop, "claude")
  drop.mention(key, "d1")
  const finish = () => program("claude", [agents(turn(7, "blocked", "idle")), backgrounded])
  await listening(drop, [() => drop.mention(key, "d2"), finish, nothing])
  assert.equal(wakes().length, 2)
  assert.deepEqual(
    calls().flatMap(({ args }) => (args[0] === "stop" ? [args] : [])),
    [["stop", "11111111"]],
  )

  program("claude", [agents(turn(8, "blocked", "idle")), backgrounded])
  drop.mention(key, "d3")
  await listening(drop, [nothing])
  assert.equal(wakes().length, 2)
})

test("a session id Claude Code does not know starts nothing", async () => {
  const drop = simulatedDrop()
  drop.mention(await connect(drop, "claude", "22222222-2222-4222-8222-222222222222"), "d1")
  const { lines } = await listening(drop, [])
  assert.match(lines[0], /no conversation with this session id/)
  assert.deepEqual(calls(), [])
})

test("the channel tells its own open session, and the listener then leaves that mention alone", async () => {
  const drop = simulatedDrop()
  const key = await connect(drop, "claude")
  drop.mention(key, "d1")
  const input = new PassThrough()
  const output = new PassThrough().setEncoding("utf8")
  const stop = new AbortController()
  const options = { env, fetch: drop.fetch, store, signal: stop.signal, log: nothing, now: () => drop.now }
  const done = channel({ ...options, input, output, session: CLAUDE })
  const messages = []
  const received = Promise.withResolvers()
  output.on("data", (text) => {
    for (const line of text.trim().split("\n")) messages.push(JSON.parse(line))
    if (messages.some(({ method }) => method)) received.resolve()
  })
  const send = (message) => input.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
  send({ id: "probe", method: "server/discover", params: {} })
  send({ id: 0, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {} } })
  send({ method: "notifications/initialized" })
  await received.promise
  input.end()
  await done
  assert.equal(messages[0].error.code, -32601)
  assert.deepEqual(messages[1].result.capabilities, { experimental: { "claude/channel": {} } })
  assert.deepEqual(messages[2], {
    jsonrpc: "2.0",
    method: "notifications/claude/channel",
    params: { content: wakeMessage(store.file(CLAUDE)) },
  })
  await listening(drop, [nothing])
  assert.deepEqual(calls(), [])
})

test("two processes refresh the sign-in once, one after the other", async () => {
  const order = []
  const task = (name) => async () => {
    order.push(`${name} in`)
    await new Promise((done) => setTimeout(done, 20))
    order.push(`${name} out`)
  }
  const path = join(root, "sign-in.lock")
  await Promise.all([withLock(path, task("a")), withLock(path, task("b"))])
  assert.deepEqual(order, ["a in", "a out", "b in", "b out"])
})
