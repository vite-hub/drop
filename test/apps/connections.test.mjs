import assert from "node:assert/strict"
import { createServer } from "node:http"
import { afterAll, beforeAll, beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { insertDrop, migrate, reset, sql, state } from "../cost/harness.mjs"
const { contentOrigin } = await import("../../server/utils/content-origin.ts")
const { gatewayCookies, parseConnections, serveGateway } = await import("../../server/utils/connections.ts")
const { default: approve } = await import("../../server/api/drops/[id]/connections.put.ts")
const { default: takeBack } = await import("../../server/api/drops/[id]/connections.delete.ts")

const received = []
const upstream = createServer((request, response) => {
  received.push({ url: request.url, authorization: request.headers.authorization })
  response.setHeader("content-type", "application/json")
  response.end(JSON.stringify({ greeting: "hello" }))
})
beforeAll(() => new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve)))
afterAll(() => new Promise((resolve) => upstream.close(resolve)))

const admin = { userId: "admin", name: "Admin", role: "admin", actorKind: "browser" }
const owner = { userId: "owner", name: "Owner", role: "member", actorKind: "browser" }
const approval = (version = 1) => JSON.stringify({ version, names: ["crm"], by: "admin", byName: "Admin", at: 1 })

migrate()
beforeEach(() => {
  reset()
  received.length = 0
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  state.connections = JSON.stringify({
    crm: {
      type: "http",
      url: `http://127.0.0.1:${upstream.address().port}/api`,
      headers: { authorization: "Bearer s3cret" },
    },
  })
  state.identities = { owner, admin }
  state.who = null
  for (const id of ["app", "other"])
    insertDrop(id, {
      kind: "app",
      filename: `${id}/`,
      blob_key: `apps/${id}/u1/archive`,
      server: JSON.stringify({ command: ["node", "server.mjs"], connections: { API_URL: "crm" } }),
      share: "private",
      connection_approval: approval(),
    })
})

function request(url, init) {
  const event = new H3Event(new Request(url, init))
  event.context.log = { set() {}, error() {}, warn() {} }
  return event
}
// An app with connections has an origin for each version.
const serverOrigin = (id, version = 1) => contentOrigin(request("https://drop.example/"), `${id}@${version}`, "server")

/** Calls the app's `crm` connection from the origin of its `version`, with a gateway cookie for `token`. */
async function call({ version, ...token } = {}, headers = {}) {
  const origin = await serverOrigin("app", version)
  const [cookie] = await gatewayCookies(request(origin), {
    l: "app",
    u: "owner",
    e: Date.now() + 60_000,
    ...token,
  })
  const response = await serveGateway(
    request(`${origin}/_gateway/crm/hello`, { headers: { ...headers, origin, cookie: cookie.split(";")[0] } }),
  )
  return { status: response.status, body: await response.text() }
}
const update = (set, id = "app") => sql.exec(`UPDATE drops SET ${set} WHERE id = '${id}'`)

test("an approved connection reaches its upstream with the operator's header", async () => {
  assert.deepEqual(await call(), { status: 200, body: '{"greeting":"hello"}' })
  assert.deepEqual(received, [{ url: "/api/hello", authorization: "Bearer s3cret" }])
})

test("a connection with forwardAuthorization sends the app's own sign-in, unless the operator set one", async () => {
  const url = `http://127.0.0.1:${upstream.address().port}/api`
  for (const [connection, authorization] of [
    [{ type: "http", url }, undefined],
    [{ type: "http", url, forwardAuthorization: true }, "Bearer reader"],
    [{ type: "http", url, forwardAuthorization: true, headers: { authorization: "Bearer s3cret" } }, "Bearer s3cret"],
  ]) {
    state.connections = JSON.stringify({ crm: connection })
    assert.equal((await call({}, { authorization: "Bearer reader" })).status, 200)
    assert.equal(received.pop().authorization, authorization)
  }
})

test("the gateway refuses a public link, another drop's token and an expired token", async () => {
  update("share = 'public'")
  assert.equal((await call()).status, 403, "a public link")
  update("share = 'private'")
  assert.equal((await call({ l: "other" })).status, 401, "another drop's token")
  assert.equal((await call({ e: Date.now() - 1 })).status, 401, "an expired token")
  assert.deepEqual(received, [])
})

test("the gateway refuses an app whose folder has a public link", async () => {
  insertDrop("folder", { kind: "folder", filename: "folder/", blob_key: null, share: "public" })
  update("parent_id = 'folder'")
  assert.equal((await call()).status, 403)
  update("share = 'private'", "folder")
  assert.equal((await call()).status, 200)
  assert.equal(received.length, 1)
})

test("the gateway refuses a token once there's a new version, the approval is taken back, or the reader loses access", async () => {
  update("version = 2")
  assert.equal((await call({ version: 2 })).status, 403, "the approval is for the earlier version")
  update(`connection_approval = '${approval(2)}'`)
  assert.equal((await call()).status, 401, "a page of the earlier version, still open on its own origin")
  assert.equal((await call({ version: 2 })).status, 200)
  update("connection_approval = NULL")
  assert.equal((await call({ version: 2 })).status, 403, "taken back")
  update(`connection_approval = '${approval(2)}'`)
  assert.equal((await call({ version: 2, u: "admin" })).status, 200, "an admin may view any drop")
  admin.role = "member"
  try {
    assert.equal((await call({ version: 2, u: "admin" })).status, 401, "no longer an admin")
  } finally {
    admin.role = "admin"
  }
  assert.equal(received.length, 2)
})

test("a connection refuses a WebSocket, which a taken back approval couldn't close", async () => {
  assert.equal((await call({}, { upgrade: "websocket", connection: "upgrade" })).status, 401)
  assert.deepEqual(received, [])
})

test("a connection the gateway can't use stops the connections without showing its URL", async () => {
  state.connections = JSON.stringify({ crm: { type: "http", url: "https://user:s3cret@crm.example/api" } })
  const { status, body } = await call()
  assert.equal(status, 503)
  assert.doesNotMatch(body, /s3cret|crm\.example/)
})

/** Calls the approval route as `who`. */
async function put(who, names, version = 1) {
  state.who = who
  const event = request("https://drop.example/api/drops/app/connections", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version, names }),
  })
  event.context.params = { id: "app" }
  try {
    return { status: 200, body: await approve(event) }
  } catch (error) {
    return { status: error.status, message: error.statusText ?? error.message }
  }
}
const stored = () =>
  JSON.parse(sql.prepare("SELECT connection_approval FROM drops WHERE id = 'app'").get().connection_approval)

test("only an admin in a browser approves, and only the connections the app asks for that this Drop defines", async () => {
  update("connection_approval = NULL")
  for (const who of [
    owner,
    { ...owner, role: "member", userId: "reader" },
    { ...admin, actorKind: "agent" },
    { ...admin, actorKind: "token" },
  ])
    assert.equal((await put(who, ["crm"])).status, 403, `${who.userId} as ${who.role}/${who.actorKind}`)
  assert.equal(stored(), null)

  assert.equal((await put(admin, ["billing"])).status, 400, "the app doesn't ask for it")
  update(
    `server = '${JSON.stringify({ command: ["node", "server.mjs"], connections: { API_URL: "crm", PAY: "billing" } })}'`,
  )
  assert.deepEqual(await put(admin, ["billing"]), {
    status: 400,
    message: "\"billing\" isn't a connection on this Drop, so it can't be approved.",
  })
  assert.equal((await put(admin, ["crm"], 0)).status, 409, "an earlier version")
  assert.equal(stored(), null)

  const { body: approved } = await put(admin, ["crm"])
  assert.equal(approved.approval.byName, "Admin")
  assert.deepEqual([approved.approved, approved.unknown], [true, ["billing"]])
  assert.deepEqual({ ...stored(), at: 0 }, { version: 1, names: ["crm"], by: "admin", byName: "Admin", at: 0 })

  state.who = owner
  const event = request("https://drop.example/api/drops/app/connections", { method: "DELETE" })
  event.context.params = { id: "app" }
  await assert.rejects(takeBack(event), { status: 403 })
  state.who = admin
  state.connections = JSON.stringify({ ...JSON.parse(state.connections), billing: JSON.parse(state.connections).crm })
  const after = await takeBack(event)
  assert.deepEqual([after.approved, after.unknown], [false, []], "a connection defined since can be approved")
  assert.equal(stored(), null)
})

test("a bad DROP_CONNECTIONS names the problem, never the value, and turns the connections off", async () => {
  const secret = "Bearer s3cret"
  for (const [raw, problem] of [
    [`{"crm": {"type": "http", "url": "http://api.example", "headers": {"authorization": "${secret}"}`, /valid JSON/],
    [
      `{"crm": {"type": "http", "url": "api.example/${secret}", "headers": {}}}`,
      /connection "crm" needs .* http or https "url"/,
    ],
    [`{"crm": {"type": "http", "url": "file:///${secret}"}}`, /connection "crm"/],
  ]) {
    const error = (() => {
      try {
        parseConnections(raw)
      } catch (error) {
        return error.message
      }
    })()
    assert.match(error, problem)
    assert.ok(!error.includes("s3cret") && !error.includes("api.example"), error)
  }
  state.connections = '{"crm": {"type": "http", "url": "not a url"}}'
  const { status, body } = await call()
  assert.equal(status, 503)
  assert.ok(!body.includes("not a url"))
})
