import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { test } from "vite-plus/test"
import { run } from "../../scripts/inbox.mjs"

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
  assert.match(lines[0], /Following: f1\nOlder: inbox list --cursor n2/)
  assert.ok(!lines.join("\n").includes(TOKEN))
})

test("list --unread drops what was read, and --json prints the page", async () => {
  const page = { items: [{ ...item, read: true }], following: [] }
  const text = cli(["list", "--unread"], { reply: { body: page } })
  await text.done
  assert.equal(text.lines[0], "Nothing unread.")
  const paged = cli(["list", "--unread"], { reply: { body: { ...page, next: "older" } } })
  await paged.done
  assert.equal(paged.lines[0], "Nothing unread on this page.\nOlder: inbox list --unread --cursor older")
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
  await assert.rejects(cli(["list"], { vars: { DROP_URL: "https://drop.example" } }).done, /DROP_TOKEN/)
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
  assert.match(stdout, /Usage: node scripts\/inbox\.mjs/)
  await assert.rejects(
    promisify(execFile)(process.execPath, ["scripts/inbox.mjs", "list"], { env: {} }),
    (error) => error.code === 2 && /DROP_TOKEN/.test(error.stderr),
  )
})

test("access commands distinguish an existing delivery from a new invitation", async () => {
  const result = {
    itemId: "m:abc",
    state: "pending",
    delivered: false,
    role: "view",
    recipient: { id: "a", name: "Ana" },
    dropId: "d",
    title: "Brief",
  }
  const invite = cli(["invite", "d", "--to", "ana@example.com", "--role", "view"], { reply: { body: result } })
  await invite.done
  assert.match(invite.lines[0], /Already sent to Ana.*Brief.*view.*pending/)
  assert.equal(invite.requests[0].url, "https://drop.example/api/inbox/access")
  assert.deepEqual(JSON.parse(invite.requests[0].init.body), {
    action: "invite",
    dropId: "d",
    to: "ana@example.com",
    role: "view",
  })
  for (const [args, expected] of [
    [["people", "d", "--query", "ana"], { action: "people", dropId: "d", query: "ana" }],
    [["invite", "d", "--user", "a"], { action: "invite", dropId: "d", userId: "a" }],
    [["access", "d"], { action: "list", dropId: "d" }],
    [["revoke", "d", "--user", "a"], { action: "revoke", dropId: "d", userId: "a" }],
    [["request", "d"], { action: "request", dropId: "d" }],
    [["accept", "m:abc"], { action: "accept", itemId: "m:abc" }],
    [["ignore", "m:abc"], { action: "ignore", itemId: "m:abc" }],
  ]) {
    const invoked = cli([...args, "--json"], { reply: { body: result } })
    await invoked.done
    assert.deepEqual(JSON.parse(invoked.requests[0].init.body), expected)
    assert.deepEqual(JSON.parse(invoked.lines[0]), result)
  }
  const ambiguous = cli(["invite", "d", "--user", "a", "--to", "another@example.com"])
  await assert.rejects(ambiguous.done, /Pass one/)
  assert.equal(ambiguous.requests.length, 0)
})

test("CLI publication and invitation have separate outcomes and a retry reuses the drop id", async () => {
  const published = { id: "brief", share: "private", page: "https://drop.example/d/brief" }
  const upload = cli(["publish", "README.md", "--json"], { reply: { body: published } })
  await upload.done
  assert.equal(upload.requests.length, 1)
  assert.equal(upload.requests[0].url, "https://drop.example/api/files/private")
  assert.equal(upload.requests[0].init.body.get("file").name, "README.md")
  assert.equal(upload.requests[0].init.headers["content-type"], undefined)
  const { id } = JSON.parse(upload.lines[0])
  const args = ["invite", id, "--user", "a", "--role", "view"]
  const failed = cli(args, { reply: { status: 404, body: { message: "Unknown account" } } })
  await assert.rejects(failed.done, /Unknown account/)
  const retry = cli(args, {
    reply: {
      body: {
        dropId: id,
        title: "Brief",
        role: "view",
        state: "pending",
        recipient: { id: "a", name: "Alex" },
        itemId: "m:1",
        delivered: false,
      },
    },
  })
  await retry.done
  assert.equal(retry.requests.length, 1)
  assert.match(retry.lines[0], /Already sent to Alex .*Brief .*view .*pending/)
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
