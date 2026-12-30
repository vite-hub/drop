// The listener against a simulated Drop and stand-in `codex`, `claude` and `t3` programs. No real session is contacted.
import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { withLock } from "../../scripts/inbox.mjs"
import { commandWaker, listen, run, sessionStore, wakeMessage } from "../../scripts/mentions.mjs"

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

/** A stand-in program. It records each call and gives the first answer whose `when` starts the arguments, after `ms`. */
function program(name, answers) {
  writeFileSync(join(root, `${name}.json`), JSON.stringify(answers))
  const path = join(root, "bin", name)
  writeFileSync(
    path,
    `#!${process.execPath}
const fs = require("node:fs")
const args = process.argv.slice(2)
const { DROP_TOKEN, CLAUDE_CONFIG_DIR, CODEX_HOME } = process.env
const record = (more) => fs.appendFileSync(${JSON.stringify(join(root, "calls"))}, JSON.stringify({ name: ${JSON.stringify(name)}, args, ...more }) + "\\n")
record({ cwd: process.cwd(), DROP_TOKEN, CLAUDE_CONFIG_DIR, CODEX_HOME })
const file = ${JSON.stringify(join(root, `${name}.json`))}
const answers = JSON.parse(fs.readFileSync(file, "utf8"))
const at = answers.findIndex((one) => one.when.every((word, index) => args[index] === word))
const { out = "", err = "", code = 0, once, ms } = answers[at] ?? {}
if (once) fs.writeFileSync(file, JSON.stringify(answers.filter((_, index) => index !== at)))
process.stdout.write(out)
process.stderr.write(err)
process.exitCode = code
if (ms) setTimeout(() => record({ finished: true }), ms)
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
const wakes = () => calls().filter(({ args }) => args[0] === "queue" || args[0] === "-p" || args[1] === "send")

const agents = (...entries) => ({ when: ["agents"], out: JSON.stringify(entries) })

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
    mention(key, id, { claimed = false, wake } = {}) {
      drop.pending.set(id, { id, key, claimed, wake })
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
      const structuredContent = { agents: [], pending: pending.map(({ id, claimed, wake }) => ({ id, claimed, wake })) }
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
async function listening(drop, steps, { stop = new AbortController(), ...options } = {}) {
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

test("retrying a partial registration keeps the first target without starting a listener early", async () => {
  const drop = simulatedDrop()
  drop.fail = ({ params }) => params.arguments?.id === "missing" && new Response("", { status: 404 })
  await assert.rejects(connect(drop, "codex", CODEX, ["--drop", "doc", "--drop", "missing"]), /404/)
  assert.deepEqual(store.list(), [])
  const key = await connect(drop, "codex", CODEX, ["--drop", "doc"])
  assert.deepEqual(
    drop.registered.map((entry) => entry.key),
    [key, key],
  )
})

test("a session disconnected during harness discovery never starts a turn", async () => {
  const drop = simulatedDrop()
  program("claude", [agents()])
  for (const [agent, session] of [
    ["codex", CODEX],
    ["claude", CLAUDE],
  ]) {
    await connect(drop, agent)
    const waking = commandWaker({ env, store })(store.get(session))
    await store.remove(session)
    await waking
  }
  assert.deepEqual(wakes(), [])
})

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
    { action: "connect", key, id: "doc", agent: { harness: "Claude Code" } },
    { action: "connect", key, id: "plan", agent: { harness: "Claude Code" } },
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
  const deliveryId = crypto.randomUUID()
  const { lines, delays } = await listening(drop, [() => drop.mention(key, deliveryId), nothing, nothing])
  const [version, queue, ...rest] = calls()
  assert.deepEqual(version.args, ["app-server", "daemon", "version"])
  assert.deepEqual(queue.args, ["queue", "--thread", CODEX, "--message", wakeMessage(store.file(CODEX)), "--resume"])
  assert.match(queue.args[4], /Skip claimed items and those with wake: false/)
  assert.equal(queue.cwd, join(root, "work"))
  assert.equal(queue.DROP_TOKEN, undefined)
  assert.deepEqual(rest, [])
  assert.deepEqual(delays, [10_000, 10_000, 10_000, 10_000])
  const visible = JSON.stringify([calls(), lines])
  for (const secret of [key, TOKEN, deliveryId]) assert.ok(!visible.includes(secret))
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
  program("claude", [agents()])
  const drop = simulatedDrop()
  await connect(drop)
  const key = await connect(drop, "claude")
  drop.mention(key, "d1")
  drop.mention(crypto.randomUUID(), "stranger")
  await listening(drop, [nothing, nothing, nothing])
  assert.deepEqual(
    wakes().map(({ name, args, CLAUDE_CONFIG_DIR }) => [name, args, CLAUDE_CONFIG_DIR]),
    [["claude", ["-p", "--resume", CLAUDE, wakeMessage(store.file(CLAUDE))], join(root, "claude")]],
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

test("Codex is not sent the message twice when it queued it but could not resume, nor at all while its server cannot start", async () => {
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

test("Codex's server is started when it is off, in the session's profile, and the message is queued once", async () => {
  const start = ["app-server", "daemon", "start"]
  program("codex", [
    { when: ["app-server", "daemon", "version"], code: 1 },
    { when: start, out: '{"status":"started"}' },
  ])
  const drop = simulatedDrop()
  const home = join(root, "codex-profile")
  await mentions(["connect", "codex", CODEX, "--cwd", join(root, "work")], {
    fetch: drop.fetch,
    env: { ...env, CODEX_HOME: home },
  })
  drop.mention(store.get(CODEX).key, "d1")
  const { lines } = await listening(drop, [nothing, nothing])
  assert.deepEqual(lines, [`${CODEX} Woke it for 1 mention.`])
  assert.deepEqual(
    calls().map(({ args }) => args.slice(0, 3)),
    [["app-server", "daemon", "version"], start, ["queue", "--thread", CODEX]],
  )
  assert.ok(calls().every(({ CODEX_HOME, DROP_TOKEN }) => CODEX_HOME === home && DROP_TOKEN === undefined))
})

test("a Codex server that cannot start keeps the mention until it can", async () => {
  const version = { when: ["app-server", "daemon", "version"], code: 1 }
  const refused = {
    when: ["app-server", "daemon", "start"],
    code: 1,
    err: "Error: no complete local package\n",
    once: true,
  }
  program("codex", [version, refused])
  const drop = simulatedDrop()
  drop.mention(await connect(drop), "d1")
  const { lines, delays } = await listening(drop, [nothing, nothing])
  assert.match(lines[0], /daemon start failed \(1\): Error: no complete local package.+codex app-server --listen/)
  assert.match(lines[1], /Woke it for 1 mention/)
  assert.equal(delays[0], 30_000)
  assert.equal(wakes().length, 1)
})

test("a second listener on the same computer does not wake the session again", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  drop.mention(await connect(drop), "d1")
  await Promise.all([listening(drop, [nothing, nothing]), listening(drop, [nothing, nothing])])
  assert.equal(wakes().length, 1)
})

test("an open Claude Code session is left alone, idle or not, and wakes when it closes", async () => {
  const drop = simulatedDrop()
  drop.mention(await connect(drop, "claude"), "d1")
  const open = (entry) => () => program("claude", [agents({ sessionId: CLAUDE, id: "11111111", ...entry })])
  open({ pid: 7, kind: "interactive", status: "idle" })()
  const { lines, delays } = await listening(drop, [
    open({ pid: 7, kind: "background", state: "blocked", status: "idle" }),
    open({ kind: "background", state: "working" }),
    open({ kind: "background", state: "done" }),
    nothing,
  ])
  assert.deepEqual(delays.slice(0, 3), [30_000, 30_000, 30_000])
  assert.match(lines[0], /The session is open/)
  assert.deepEqual(
    calls().map(({ args }) => args[0]),
    ["agents", "agents", "agents", "agents", "-p"],
  )
})

const THREAD = "mcp:thread"
const inT3 = (more) => ({ ...env, T3CODE_THREAD_ID: THREAD, T3CODE_HOME: join(root, "t3"), ...more })
const claudeInT3 = () => inT3({ CLAUDE_CODE_SESSION_ID: CLAUDE, CLAUDE_CODE_ENTRYPOINT: "t3-code" })
const codexInT3 = () => inT3({ CODEX_THREAD_ID: CODEX, CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "T3 Code" })
const thread = ({ run = null, questions = 0 } = {}) => {
  const out = JSON.stringify({ thread: { activeRunId: run, pendingRequestCount: questions } })
  return program("t3", [{ when: ["thread", "show"], out }])
}

test("a session in T3 Code wakes in its own thread, once, while T3 Code holds it open", async () => {
  program("claude", [agents({ sessionId: CLAUDE, pid: 7, kind: "interactive", status: "idle" })])
  thread()
  for (const [session, inside] of [
    [CLAUDE, claudeInT3()],
    [CODEX, codexInT3()],
  ]) {
    const drop = simulatedDrop()
    await mentions(["connect"], { fetch: drop.fetch, env: inside })
    const before = calls().length
    drop.mention(store.get(session).key, "d1")
    const { lines } = await listening(drop, [nothing, nothing, nothing])
    assert.deepEqual(lines, [`${session} Woke it for 1 mention.`])
    assert.deepEqual(
      calls()
        .slice(before)
        .map(({ name, args, DROP_TOKEN }) => [name, args, DROP_TOKEN]),
      [
        ["t3", ["thread", "show", THREAD, "--messages", "0", "--json", "--base-dir", join(root, "t3")], undefined],
        [
          "t3",
          ["thread", "send", THREAD, wakeMessage(store.file(session)), "--json", "--base-dir", join(root, "t3")],
          undefined,
        ],
      ],
    )
    await mentions(["disconnect", session])
  }
})

test("a T3 Code session waits for its thread ID before waking pending mentions", async () => {
  const drop = simulatedDrop()
  const inside = codexInT3()
  await mentions(["connect"], { fetch: drop.fetch, env: { ...inside, T3CODE_THREAD_ID: undefined } })
  drop.mention(store.get(CODEX).key, "d1")
  await listening(drop, [nothing])
  assert.deepEqual(calls(), [])

  thread()
  await mentions(["connect"], { fetch: drop.fetch, env: inside })
  await listening(drop, [nothing])
  assert.deepEqual(
    wakes().map(({ name }) => name),
    ["t3"],
  )
})

test("a T3 Code thread that works or waits on a question gets one message after its turn", async () => {
  thread({ run: "run:1" })
  const drop = simulatedDrop()
  await mentions(["connect"], { fetch: drop.fetch, env: claudeInT3() })
  const { key } = store.get(CLAUDE)
  drop.mention(key, "d1")
  const { lines, delays } = await listening(drop, [
    () => drop.mention(key, "d2"),
    () => thread({ questions: 1 }),
    () => {
      assert.equal(wakes().length, 0)
      thread()
    },
    nothing,
    nothing,
  ])
  assert.deepEqual(delays.slice(0, 3), [30_000, 30_000, 30_000])
  assert.match(lines[0], /T3 Code thread is working/)
  assert.equal(lines[1], `${CLAUDE} Woke it for 2 mentions.`)
  assert.equal(wakes().length, 1)
})

test("a T3 Code thread that cannot be reached is tried again without resuming the session elsewhere", async () => {
  program("claude", [agents()])
  program("t3", [{ when: ["thread"], code: 1, err: "No running T3 Code server" }])
  const drop = simulatedDrop()
  await mentions(["connect"], { fetch: drop.fetch, env: claudeInT3() })
  drop.mention(store.get(CLAUDE).key, "d1")
  const { lines } = await listening(drop, [() => thread(), nothing])
  assert.match(lines[0], /t3 thread show failed \(1\): No running T3 Code server/)
  assert.match(lines[1], /Woke it for 1 mention/)
  assert.deepEqual([...new Set(calls().map(({ name }) => name))], ["t3"])
})

test("a session someone starts in a T3 Code terminal is not mistaken for the thread's agent", async () => {
  program("claude", [agents()])
  const drop = simulatedDrop()
  const pane = inT3({ CLAUDE_CODE_SESSION_ID: CLAUDE, CLAUDE_CODE_ENTRYPOINT: "cli" })
  await mentions(["connect"], { fetch: drop.fetch, env: pane })
  drop.mention(store.get(CLAUDE).key, "d1")
  await listening(drop, [nothing])
  assert.deepEqual(
    wakes().map(({ name }) => name),
    ["claude"],
  )
})

test("a Claude Code turn outlives the wake that started it, and its output is not printed", async () => {
  program("claude", [agents(), { when: ["-p"], out: "a private answer", ms: 1500 }])
  const drop = simulatedDrop()
  drop.mention(await connect(drop, "claude"), "d1")
  const { lines } = await listening(drop, [nothing], { wake: commandWaker({ env, store, started: 50 }) })
  const finished = () => calls().filter((one) => one.finished).length
  assert.equal(finished(), 0)
  assert.deepEqual(lines, [`${CLAUDE} Woke it for 1 mention.`])
  for (let tries = 0; !finished() && tries < 100; tries++) await new Promise((done) => setTimeout(done, 50))
  assert.equal(finished(), 1)
})

test("a Claude Code turn that cannot start is tried again, without printing why", async () => {
  program("claude", [agents(), { when: ["-p"], code: 1, out: "a private answer", once: true }])
  const drop = simulatedDrop()
  drop.mention(await connect(drop, "claude"), "d1")
  const { lines } = await listening(drop, [nothing, nothing])
  assert.match(lines[0], /claude could not resume the session \(1\)/)
  assert.match(lines[1], /Woke it for 1 mention/)
  assert.ok(!lines.join().includes("private"))
})

test("a session connected from the default profile wakes in it, whatever profile the listener runs with", async () => {
  program("claude", [agents()])
  const drop = simulatedDrop()
  const { CLAUDE_CONFIG_DIR: _, ...plain } = env
  await mentions(["connect", "claude", CLAUDE, "--cwd", join(root, "work")], { fetch: drop.fetch, env: plain })
  drop.mention(store.get(CLAUDE).key, "d1")
  await listening(drop, [nothing])
  assert.equal(calls().length, 2)
  for (const call of calls()) assert.equal(call.CLAUDE_CONFIG_DIR, undefined)
})

test("a delivery claimed while the list is read, or whose event is repeated, does not wake the session again", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  await listening(drop, [() => drop.mention(key, "d1"), nothing])
  assert.equal(wakes().length, 1)

  const { fetch } = drop
  let late = true
  drop.fetch = async (url, init) => {
    const response = await fetch(url, init)
    if (init.headers["mcp-method"] === "tools/call" && late) {
      late = false
      drop.mention(key, "d2", { claimed: true })
    }
    return response
  }
  await listening(drop, [nothing, nothing])
  assert.equal(late, false)
  assert.equal(wakes().length, 1)

  // The same events again, as after a poll whose answer was lost.
  drop.fetch = (url, init) => {
    const message = JSON.parse(init.body)
    if (message.method === "events/poll" && message.params.cursor === "2") message.params.cursor = "0"
    return fetch(url, { ...init, body: JSON.stringify(message) })
  }
  await listening(drop, [nothing, nothing])
  assert.equal(wakes().length, 1)

  drop.fetch = fetch
  await listening(drop, [() => drop.mention(key, "d1"), nothing])
  assert.equal(wakes().length, 2)
})

test("a mention that may not wake the session waits, and one that becomes visible without an event is found", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  const allow = () => {
    drop.pending.get("stranger").wake = true
    drop.now += 6 * MINUTE
  }
  await listening(drop, [
    () => drop.mention(key, "stranger", { wake: false }),
    later(drop, 6),
    () => assert.equal(wakes().length, 0),
    allow,
    () => assert.equal(wakes().length, 1),
    () => {
      drop.pending.set("restored", { id: "restored", key, claimed: false })
      drop.now += 6 * MINUTE
    },
    nothing,
  ])
  assert.equal(wakes().length, 2)
})

test("disconnect takes one session id and never another path", async () => {
  const drop = simulatedDrop()
  await connect(drop)
  const signIn = join(root, "config/drop/inbox.json")
  writeFileSync(signIn, "{}")
  for (const args of [["../inbox"], [""], [CODEX, CLAUDE]])
    await assert.rejects(mentions(["disconnect", ...args]), /Usage: drop-mentions disconnect/)
  assert.ok(existsSync(signIn) && store.get(CODEX))
})

/** Runs `change` once, while the listener waits for the pending list of `key`. */
function duringPoll(drop, key, change) {
  const { fetch } = drop
  drop.fetch = async (url, init) => {
    const { method, params } = JSON.parse(init.body)
    if (method === "tools/call" && params.arguments.key === key && drop.fetch !== fetch) {
      drop.fetch = fetch
      await change()
    }
    return fetch(url, init)
  }
  return { ...drop, fetch: (url, init) => drop.fetch(url, init) }
}

test("disconnecting during a poll wakes nothing, forgets the state and keeps the lock file", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const key = await connect(drop)
  await listening(drop, [nothing])
  assert.ok(existsSync(join(root, `config/drop/sessions/state/${CODEX}.json`)))
  drop.mention(key, "d1")
  const stop = new AbortController()
  const disconnected = Promise.withResolvers()
  const polling = duringPoll(drop, key, () => {
    disconnected.resolve(mentions(["disconnect", CODEX]).finally(() => stop.abort()))
  })
  await listening(polling, [], { stop })
  await disconnected.promise
  assert.deepEqual(calls(), [])
  assert.equal(store.get(CODEX), undefined)
  assert.ok(!existsSync(join(root, `config/drop/sessions/state/${CODEX}.json`)))
  assert.ok(existsSync(store.lock(CODEX)))
})

test("connecting with another key during a poll wakes the session only for the new key", async () => {
  program("codex", [running])
  const drop = simulatedDrop()
  const old = await connect(drop)
  await listening(drop, [nothing])
  const key = crypto.randomUUID()
  drop.mention(key, "new")
  drop.mention(old, "d1")
  const rebind = () =>
    mentions(["connect", "codex", CODEX, "--key-stdin"], { fetch: drop.fetch, stdin: async () => key })
  await listening(duringPoll(drop, old, rebind), [nothing])
  assert.equal(wakes().length, 1)
  assert.equal(store.get(CODEX).key, key)
  assert.deepEqual(Object.keys(store.state(store.get(CODEX)).woken), ["new"])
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
