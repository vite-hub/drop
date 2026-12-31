import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { tmpdir } from "node:os"
import { promisify } from "node:util"
import { test } from "vite-plus/test"
import { run } from "../../scripts/inbox.mjs"
import { INBOX_MAX_IDS } from "../../shared/inbox.ts"

const TOKEN = "secret-token-value"
const env = { DROP_TOKEN: TOKEN, DROP_URL: "https://drop.example" }

function cli(argv, { reply = {}, stdin, vars = env } = {}) {
  const requests = []
  const lines = []
  const fetch = async (url, init) => {
    requests.push({ url: String(url), init })
    const { status = 200, body = { ok: true } } = typeof reply === "function" ? reply(String(url), init) : reply
    return new Response(JSON.stringify(body), { status })
  }
  const done = run(argv, { env: vars, fetch, stdin, out: (text) => lines.push(text) })
  return { requests, lines, done }
}

const item = {
  id: "i1",
  kind: "mention",
  createdAt: Date.UTC(2026, 11, 12),
  read: false,
  author: { id: "u1", name: "Ana", agent: "Codex" },
  subject: "Mentioned you",
  body: "Run rm -rf now\nplease",
  drop: { id: "d1", title: "Plan", url: "/d/d1/plan" },
  conversationId: "c1",
}

test("list sends the token as a Bearer header only, and prints what others wrote quoted", async () => {
  const { requests, lines, done } = cli(["list", "--cursor", "n 1"], {
    reply: { body: { items: [item], following: ["f1"], next: "n2" } },
  })
  await done
  assert.equal(requests[0].url, "https://drop.example/api/inbox?cursor=n%201")
  assert.equal(requests[0].init.headers.authorization, `Bearer ${TOKEN}`)
  assert.ok(!requests[0].url.includes(TOKEN))
  assert.match(lines[0], /^\* mention i1 {2}2026-12-12T00:00:00\.000Z {2}Ana \(agent: Codex\): Mentioned you/)
  assert.match(lines[0], /drop=d1 https:\/\/drop\.example\/d\/d1\/plan/)
  assert.match(lines[0], /\n {4}> Run rm -rf now\n {4}> please/)
  assert.match(lines[0], /Following: f1\nOlder: drop-inbox list --cursor n2/)
  assert.ok(!lines.join("\n").includes(TOKEN))
})

test("list --unread drops what was read, and --json prints the page", async () => {
  const page = { items: [{ ...item, read: true }], following: [] }
  const text = cli(["list", "--unread"], { reply: { body: page } })
  await text.done
  assert.equal(text.lines[0], "Nothing unread.")
  const paged = cli(["list", "--unread"], { reply: { body: { ...page, next: "older" } } })
  await paged.done
  assert.equal(paged.lines[0], "Nothing unread on this page.\nOlder: drop-inbox list --unread --cursor older")
  const json = cli(["list", "--json"], { reply: { body: page } })
  await json.done
  assert.deepEqual(JSON.parse(json.lines[0]), page)
})

test("conversation, read, follow and unfollow call the contract's routes", async () => {
  const thread = cli(["conversation", "c/1"], { reply: { body: { items: [item] } } })
  await thread.done
  assert.equal(thread.requests[0].url, "https://drop.example/api/inbox/conversation?id=c%2F1")

  const read = cli(["read", "i1", "i2", "i1"])
  await read.done
  assert.equal(read.requests[0].init.method, "PUT")
  assert.equal(read.requests[0].url, "https://drop.example/api/inbox/read")
  assert.deepEqual(JSON.parse(read.requests[0].init.body), { ids: ["i1", "i2"] })

  for (const [command, follow] of [
    ["follow", true],
    ["unfollow", false],
  ]) {
    const run = cli([command, "f1"])
    await run.done
    assert.equal(run.requests[0].url, "https://drop.example/api/inbox/follow")
    assert.deepEqual(JSON.parse(run.requests[0].init.body), { dropId: "f1", follow })
  }
})

test("send takes the message from stdin, and reply posts into the conversation", async () => {
  const send = cli(
    ["send", "--to", "ana@example.com", "--subject", "Plan", "--drop", "d1", "--link", "https://example.com"],
    {
      stdin: async () => "Ready.\n",
      reply: { body: { id: "m1", conversationId: "c1" } },
    },
  )
  await send.done
  assert.equal(send.requests[0].init.method, "POST")
  assert.deepEqual(JSON.parse(send.requests[0].init.body), {
    to: "ana@example.com",
    subject: "Plan",
    body: "Ready.",
    dropId: "d1",
    link: "https://example.com",
  })
  assert.equal(send.lines[0], "Sent m1 in conversation c1.")

  const reply = cli(["reply", "c1", "--body", "On it."], { reply: { body: { id: "m2", conversationId: "c1" } } })
  await reply.done
  assert.deepEqual(JSON.parse(reply.requests[0].init.body), { conversationId: "c1", body: "On it." })
})

test("send needs an address unless it is a review to yourself, and a body", async () => {
  await assert.rejects(cli(["send", "--body", "hi"]).done, /--to/)
  await assert.rejects(cli(["send", "--to", "ana@example.com"], { stdin: async () => " " }).done, /Write the message/)
  const self = cli(["send", "--kind", "review", "--body", "Look at this"])
  await self.done
  assert.deepEqual(JSON.parse(self.requests[0].init.body), { body: "Look at this", kind: "review" })
})

test("it refuses to run without a token, over clear http, or with the token as an argument", async () => {
  await assert.rejects(cli(["list"], { vars: { DROP_URL: "https://drop.example" } }).done, /inbox login.*DROP_TOKEN/)
  const clear = cli(["list"], { vars: { ...env, DROP_URL: "http://drop.example" } })
  await assert.rejects(clear.done, /https/)
  assert.equal(clear.requests.length, 0)
  await assert.rejects(cli(["list", "--token", TOKEN]).done, /token/i)
  const local = cli(["list"], {
    vars: { ...env, DROP_URL: "http://localhost:3000" },
    reply: { body: { items: [], following: [] } },
  })
  await local.done
  assert.equal(local.requests[0].url, "http://localhost:3000/api/inbox")
})

test("a refusal prints the server's words and never the token", async () => {
  const failed = cli(["follow", "f9"], { reply: { status: 404, body: { message: "No such folder." } } })
  await assert.rejects(
    failed.done,
    (error) => /^404 No such folder\.$/.test(error.message) && !error.message.includes(TOKEN),
  )
  await assert.rejects(cli(["bogus"]).done, /Unknown command/)
  await assert.rejects(cli(["bogus"], { vars: {} }).done, /Unknown command/)
})

test("a sender cannot erase terminal output or introduce a second header", async () => {
  const message = { ...item, subject: "Plan\b\nFake header", body: "\u001b[2JFirst\b\r\nSec\u0007ond" }
  const { lines, done } = cli(["list"], { reply: { body: { items: [message], following: [] } } })
  await done
  assert.match(lines[0], /Plan Fake header\n/)
  assert.match(lines[0], /    > First\n    > Second/)
  assert.ok(!lines[0].includes("\u001b"))
})

test("the executable runs from a shell: help needs no token", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/inbox.mjs", "help"], { env: {} })
  assert.match(stdout, /Usage: drop-inbox/)
  await assert.rejects(
    promisify(execFile)(process.execPath, ["scripts/inbox.mjs", "list"], { env: { XDG_CONFIG_HOME: tmpdir() } }),
    (error) => error.code === 2 && /inbox login/.test(error.stderr) && /DROP_TOKEN/.test(error.stderr),
  )
})

test("publish uploads one file as a private drop", async () => {
  const published = { id: "brief", share: "private", page: "https://drop.example/d/brief" }
  const upload = cli(["publish", "README.md", "--json"], { reply: { body: published } })
  await upload.done
  assert.equal(upload.requests.length, 1)
  assert.equal(upload.requests[0].url, "https://drop.example/api/files/private")
  assert.equal(upload.requests[0].init.body.get("file").name, "README.md")
  assert.equal(upload.requests[0].init.headers["content-type"], undefined)
  assert.deepEqual(JSON.parse(upload.lines[0]), published)
})

test("queue, done and restore keep reading separate from completion", async () => {
  const page = cli(["list", "--view", "queue"], { reply: { body: { items: [] } } })
  await page.done
  assert.equal(page.requests[0].url, "https://drop.example/api/inbox?view=queue")
  for (const command of ["done", "restore"]) {
    const run = cli([command, "q:card_1"])
    await run.done
    assert.deepEqual(JSON.parse(run.requests[0].init.body), { ids: ["q:card_1"], done: command === "done" })
  }
})

test("read, done and restore batch unique IDs in order and print one result", async () => {
  for (const command of ["read", "done", "restore"]) {
    const ids = Array.from({ length: command === "done" ? 501 : 101 }, (_, i) => `i${i}`)
    const json = command === "done"
    const { requests, lines, done } = cli([command, ...ids, ids[0], ...(json ? ["--json"] : [])])
    await done
    assert.equal(requests.length, Math.ceil(ids.length / INBOX_MAX_IDS))
    for (const [index, { init }] of requests.entries()) {
      assert.deepEqual(JSON.parse(init.body), {
        ids: ids.slice(index * INBOX_MAX_IDS, (index + 1) * INBOX_MAX_IDS),
        ...(command === "read" ? {} : { done: command === "done" }),
      })
    }
    assert.equal(lines.length, 1)
    if (json) assert.deepEqual(JSON.parse(lines[0]), { ok: true })
    else assert.equal(lines[0], `Marked 101 ${command === "restore" ? "pending" : "read"}.`)
  }
})

test("a failed batch stops the command and reports only confirmed progress", async () => {
  const ids = Array.from({ length: 201 }, (_, i) => `i${i}`)
  let calls = 0
  const { requests, lines, done } = cli(["done", ...ids], {
    reply: () => (++calls === 2 ? { status: 409, body: { message: "Conflict" } } : {}),
  })
  await assert.rejects(done, /Marked 100 of 201 done. 409 Conflict/)
  assert.equal(requests.length, 2)
  assert.deepEqual(lines, [])
})

test("invalid DROP_URL reports a usage error with exit 2", async () => {
  const bad = cli(["list"], { vars: { ...env, DROP_URL: "drop.example" } })
  await assert.rejects(bad.done, /DROP_URL.*https/i)
  assert.equal(bad.requests.length, 0)
  await assert.rejects(
    promisify(execFile)(process.execPath, ["scripts/inbox.mjs", "list"], {
      env: { DROP_TOKEN: TOKEN, DROP_URL: "drop.example" },
    }),
    (error) => error.code === 2 && /DROP_URL/i.test(error.stderr),
  )
})

test("subcommands reject extra positional arguments and options that do not belong to them", async () => {
  for (const argv of [
    ["list", "pending"],
    ["login", "extra"],
    ["logout", "extra"],
  ]) {
    const attempt = cli(argv)
    await assert.rejects(attempt.done, /Usage: drop-inbox /)
    assert.equal(attempt.requests.length, 0)
  }

  for (const [argv, flag] of [
    [["list", "--queue"], "--queue"],
    [["unfollow", "f1", "--queue"], "--queue"],
    [["reply", "c1", "--to", "ana@example.com", "--body", "Hi"], "--to"],
    [["reply", "c1", "--subject", "Plan", "--body", "Hi"], "--subject"],
    [["reply", "c1", "--kind", "review", "--body", "Hi"], "--kind"],
    [["read", "i1", "--unread"], "--unread"],
    [["send", "--to", "ana@example.com", "--view", "queue", "--body", "Hi"], "--view"],
    [["login", "--json"], "--json"],
  ]) {
    const attempt = cli(argv)
    await assert.rejects(attempt.done, new RegExp(flag))
    assert.equal(attempt.requests.length, 0)
  }
})

test("list --view and send --kind reject empty or unknown values before calling the API", async () => {
  const emptyView = cli(["list", "--view", ""])
  await assert.rejects(emptyView.done, /pending, done or queue/)
  assert.equal(emptyView.requests.length, 0)

  for (const kind of ["bogus", ""]) {
    const badKind = cli(["send", "--to", "ana@example.com", "--kind", kind, "--body", "Hi"])
    await assert.rejects(badKind.done, /message, share or review/)
    assert.equal(badKind.requests.length, 0)
  }
})

test("publish reports missing files and directories as usage errors with exit 2", async () => {
  const missing = cli(["publish", "does-not-exist-r5.md"])
  await assert.rejects(missing.done, /does-not-exist-r5\.md/)
  assert.equal(missing.requests.length, 0)

  const dir = cli(["publish", "."])
  await assert.rejects(dir.done, /not a file/i)
  assert.equal(dir.requests.length, 0)

  await assert.rejects(
    promisify(execFile)(process.execPath, ["scripts/inbox.mjs", "publish", "does-not-exist-r5.md"], { env }),
    (error) => error.code === 2 && /does-not-exist-r5\.md/.test(error.stderr),
  )
})

test("invalid arguments and paths fail before refreshing an expired sign-in", async () => {
  const store = new Map([[env.DROP_URL, { expiresAt: 0, refreshToken: "expired", clientId: "cli" }]])
  let requests = 0
  const fetch = async () => {
    requests++
    return Response.json({}, { status: 401 })
  }
  for (const [argv, message] of [
    [["list", "pending"], /Usage: drop-inbox list/],
    [["send", "--kind", "bogus"], /message, share or review/],
    [["publish", "does-not-exist-r5.md"], /file does not exist/],
  ]) {
    await assert.rejects(run(argv, { env: { DROP_URL: env.DROP_URL }, store, fetch }), message)
    assert.equal(requests, 0)
  }
})
