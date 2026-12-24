import assert from "node:assert/strict"
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { DatabaseSync } from "node:sqlite"
import { H3Event, toResponse } from "vite-hub/server"
import { migrations } from "../../scripts/migrations.mjs"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: keyGet } = await import("../../server/api/push/index.get.ts")
const { default: phonePost } = await import("../../server/api/push/index.post.ts")
const { callInbox, notifyOperation } = await import("../../server/utils/inbox-operations.ts")
const { publishInput } = await import("../../server/utils/publish.ts")

const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/phone"
const sent = []
let answer = 201
let phone

migrate()
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM session; DELETE FROM vitehub_web_push_subscriptions")
  signIn("s1")
  sent.length = 0
  answer = 201
  phone = createECDH("prime256v1")
  phone.generateKeys()
  phone.secret = randomBytes(16)
  vi.stubGlobal("fetch", async (url, init) => {
    sent.push({ url, ...init })
    return new Response(null, { status: answer })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete state.auth
})

function signIn(id, expiresAt = Date.now() + 60_000) {
  sql
    .prepare("INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES (?, ?, 'owner', ?, 0)")
    .run(id, id, expiresAt)
  state.auth = { api: { getSession: async () => ({ headers: new Headers(), response: { session: { id } } }) } }
}
function request(body) {
  const event = new H3Event(
    new Request("https://drop.example/api/push", {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  return event
}
async function register(over = {}, as = who) {
  state.who = as
  const event = request({
    endpoint: ENDPOINT,
    p256dh: phone.getPublicKey("base64url"),
    auth: phone.secret.toString("base64url"),
    ...over,
  })
  const value = await Promise.resolve()
    .then(() => phonePost(event))
    .catch((error) => error)
  return (await toResponse(value, event)).status
}
const publish = (input) =>
  publishInput(agent, { markdown: "# Approve the login", changelog: "The code expires at 10:05", ...input }, request())
const notify = (input) => callInbox(request(), agent, "mcp", notifyOperation, { kind: "review", ...input })

/** Reads a push as the phone does (RFC 8291), so the test fails if a real phone couldn't. */
function open(body) {
  const bytes = Buffer.from(body)
  const salt = bytes.subarray(0, 16)
  const server = bytes.subarray(21, 21 + bytes[20])
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), server])
  const ikm = hkdfSync("sha256", phone.computeSecret(server), phone.secret, info, 32)
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16))
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12))
  const record = bytes.subarray(21 + bytes[20])
  const decipher = createDecipheriv("aes-128-gcm", key, nonce)
  decipher.setAuthTag(record.subarray(-16))
  const plain = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]).toString()
  return JSON.parse(plain.slice(0, plain.lastIndexOf("}") + 1))
}

test("an urgent publish reaches the phone, which can read it, and an ordinary one doesn't", async () => {
  assert.equal(await register(), 200)
  await publish({ lifetime: "review" })
  await publish({ lifetime: "review", notify: true })
  assert.equal(sent.length, 0)

  const { text, result } = await publish({ lifetime: "review", urgent: true })
  assert.match(text, /Alerted 1 phone\./)
  assert.equal(result.phones, "Alerted 1 phone.")
  assert.equal(sent[0].url, ENDPOINT)
  assert.deepEqual(open(sent[0].body), {
    title: "Approve the login",
    body: "The code expires at 10:05",
    url: result.url,
  })
  const headers = new Headers(sent[0].headers)
  assert.equal(headers.get("urgency"), "high")
  assert.ok(headers.get("authorization").includes((await keyGet(request())).publicKey))
})

test("notify_user alerts only the user's own phone, and opens the message", async () => {
  await register()
  await assert.rejects(() => notify({ to: "ana@example.com", body: "Hi", urgent: true }), /only your own phone/)
  assert.equal(sent.length, 0)
  assert.equal(sql.prepare("SELECT count(*) n FROM inbox_messages").get().n, 0)

  const { output } = await notify({ subject: "SMS code", body: "Open your phone", urgent: true })
  assert.equal(output.phones, "Alerted 1 phone.")
  const url = `https://drop.example/inbox?conversation=${output.conversationId}`
  assert.deepEqual(open(sent[0].body), { title: "SMS code", body: "Open your phone", url })
})

test("a phone stops getting alerts once it signs out, its session ends or its push service forgets it", async () => {
  await register()
  sql.prepare("DELETE FROM session WHERE id = 's1'").run()
  assert.match((await publish({ lifetime: "review", urgent: true })).text, /No phone/)

  signIn("s2", Date.now() - 1)
  await register()
  assert.match((await publish({ lifetime: "review", urgent: true })).text, /No phone/)
  assert.equal(sent.length, 0)

  signIn("s3")
  await register()
  answer = 410
  assert.match((await publish({ lifetime: "review", urgent: true })).text, /alert failed/)
  assert.equal(sql.prepare("SELECT count(*) n FROM vitehub_web_push_subscriptions").get().n, 0)
})

test("a push service that is down never fails the publish", async () => {
  await register()
  vi.stubGlobal("fetch", async () => {
    throw new Error("network")
  })
  const { text, result } = await publish({ lifetime: "review", urgent: true })
  assert.equal(result.publicationStatus, "published")
  assert.match(text, /alert failed.*do not send it again/)
})

test("one phone that can't be reached doesn't hide that another was", async () => {
  await register()
  await register({ endpoint: `${ENDPOINT}-2` })
  vi.stubGlobal("fetch", async (url) => {
    if (url === ENDPOINT) throw new Error("network")
    return new Response(null, { status: 201 })
  })
  assert.equal((await publish({ lifetime: "review", urgent: true })).result.phones, "Alerted 1 phone.")
})

test("only a signed-in phone registers, with an address on Android's push service", async () => {
  assert.equal(await register({}, agent), 403)
  assert.equal(await register({ endpoint: "https://internal.example/hook" }), 400)
  assert.equal(await register({ endpoint: "https://fcm.googleapis.com.evil.example/" }), 400)
  assert.equal(sql.prepare("SELECT count(*) n FROM vitehub_web_push_subscriptions").get().n, 0)
})

test("a phone registered before ViteHub Web Push keeps its owner, its session and the key it subscribed with", () => {
  const all = migrations()
  const move = all.findIndex(({ tag }) => tag.endsWith("_vitehub_web_push"))
  const database = new DatabaseSync(":memory:")
  for (const { sql } of all.slice(0, move)) database.exec(sql)
  database.exec(`
    INSERT INTO user (id, name, email) VALUES ('ana', 'Ana', 'ana@example.com');
    INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES ('s1', 's1', 'ana', 9, 0);
    INSERT INTO push_keys VALUES (1, 'public', 'private');
    INSERT INTO push_subscriptions (endpoint, user_id, session_id, p256dh, auth, created_at)
      VALUES ('https://fcm.googleapis.com/a', 'ana', 's1', 'p', 'a', 5);
  `)
  database.exec(all[move].sql)
  const row = (query) => ({ ...database.prepare(query).get() })
  assert.deepEqual(row("SELECT * FROM vitehub_web_push_keys"), {
    id: "vapid",
    public_key: "public",
    private_key: "private",
  })
  assert.deepEqual(row("SELECT * FROM vitehub_web_push_subscriptions"), {
    endpoint: "https://fcm.googleapis.com/a",
    user_id: "ana",
    session_id: "s1",
    device: null,
    p256dh: "p",
    auth: "a",
    created_at: 5,
  })
})
