import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { H3 } from "vite-hub/server"
import { vitehub } from "vite-hub"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { migrate, reset, state } from "../cost/harness.mjs"

const { default: membersOnly } = await import("../../server/middleware/0.2.members-only.ts")
const app = new H3().use(membersOnly).all("/**", () => "reached the route")
const request = (path, method = "GET") =>
  app.fetch(
    new Request(`https://drop.quiver.dk${path}`, { method, headers: { origin: "https://pr1481.preview.quiver.dk" } }),
  )

migrate()
beforeEach(() => {
  reset()
  state.members = "github-org:acme"
})
afterEach(() => {
  state.members = ""
})

// review.js on a site sends no Drop session, only its review token, which each route checks (server/utils/review.ts).
test("a members-only Drop lets every review.js route through to its token check", async () => {
  for (const [method, path] of [
    ["OPTIONS", "/api/review/comments"],
    ["GET", "/api/review/comments"],
    ["POST", "/api/review/comments"],
    ["OPTIONS", "/api/review/comments/1"],
    ["PATCH", "/api/review/comments/1"],
    ["OPTIONS", "/api/review/comments/1/replies"],
    ["POST", "/api/review/comments/1/replies"],
    ["OPTIONS", "/api/review/images/abc"],
    ["GET", "/api/review/images/abc"],
    ["OPTIONS", "/api/review/fields"],
    ["GET", "/api/review/fields"],
    ["OPTIONS", "/api/review/tour"],
    ["GET", "/api/review/tour"],
    ["OPTIONS", "/api/review/folder"],
    ["GET", "/api/review/folder"],
    ["OPTIONS", "/api/review/approval"],
    ["POST", "/api/review/approval"],
    ["OPTIONS", "/api/review/seen"],
    ["POST", "/api/review/seen"],
    ["GET", "/api/review/prompt"],
    ["POST", "/api/review/prompt/refresh"],
    ["GET", "/api/review/link"],
    ["OPTIONS", "/api/review/folder/refresh"],
    ["POST", "/api/review/folder/refresh"],
  ]) {
    const response = await request(path, method)
    assert.equal(response.status, 200, `${method} ${path}`)
  }
})

test("the rest of /api/review still needs a member", async () => {
  for (const [method, path] of [
    ["POST", "/api/review/token"],
    ["POST", "/api/review/sites"],
    ["POST", "/api/review/open"],
    ["GET", "/api/review/comments/1/replies/x"],
  ]) {
    const response = await request(path, method)
    assert.equal(response.status, 401, `${method} ${path}`)
  }
})

test("a public link can refresh comments through the same share check as the initial read", async () => {
  assert.equal((await request("/api/drops/abc/comments/refresh", "POST")).status, 200)
  assert.equal((await request("/api/drops/abc/comments/other", "POST")).status, 401)
})

// Like a public link's page, a folder's skills check the folder's share themselves (server/utils/hub-skills.ts).
test("a members-only Drop lets a folder's skill discovery through, and nothing else below a link", async () => {
  for (const path of [
    "/d/abc/skill-hub/.well-known/agent-skills/index.json",
    "/d/abc/.well-known/skills/release-notes/scripts/check.mjs",
  ])
    assert.equal((await request(path)).status, 200, path)
  for (const path of ["/d/abc/skill-hub/.well-known/other/index.json", "/d/abc/skill-hub/deeper/page"])
    assert.equal((await request(path)).status, 401, path)
})

// ViteHub serves Comments, Realtime and the Console's reads under /_vitehub, outside /api.
test("a members-only Drop gates ViteHub's data routes, and leaves its signed and static ones open", async () => {
  for (const path of [
    "/_vitehub/comments/threads",
    "/_vitehub/comments/auth/github",
    "/_vitehub/realtime/drafts/abc",
    "/_vitehub/console/status",
    "/api/_vitehub/comments/threads",
    "/api/_vitehub/realtime/drafts/abc",
  ])
    assert.equal((await request(path)).status, 401, path)
  for (const path of [
    "/_vitehub/comments/attachments/abc",
    "/api/_vitehub/comments/attachments/abc",
    "/_vitehub/realtime/latest/abc",
    "/_vitehub/realtime/presence/abc",
    "/api/_vitehub/realtime/presence/abc",
    "/_vitehub/rpc/comment-fields.read",
    "/_vitehub/comments/assets/overlay.js",
    "/_vitehub/console/assets/page-tool.js",
  ])
    assert.equal((await request(path)).status, 200, path)
})

test.for(["/_vitehub/realtime/inbox/items", "/_vitehub/realtime/conversation/abc"])(
  "a members-only Drop lets internal notices reach the Durable Object route %s",
  async (path) => {
    const delivered = []
    const receiver = new H3().use(membersOnly).post(path, async (event) => {
      delivered.push(await event.req.json())
      return { delivered: 1 }
    })
    const notice = { body: { type: "inbox" }, user: ["recipient"] }
    const headers = { "x-vitehub-realtime-request": "1", "content-type": "application/json" }
    const send = (context, url = `https://vitehub.internal${path}?notice=1`, requestHeaders = headers) =>
      receiver.fetch(
        Object.assign(new Request(url, { method: "POST", headers: requestHeaders, body: JSON.stringify(notice) }), {
          runtime: { name: "cloudflare", cloudflare: { context } },
        }),
      )
    const worker = { waitUntil() {} }
    const durable = { ...worker, storage: {} }
    assert.equal((await send(worker)).status, 401)
    assert.equal((await send(durable, `https://drop.quiver.dk${path}?notice=1`)).status, 401)
    assert.equal((await send(durable, `https://vitehub.internal${path}`)).status, 401)
    assert.equal((await send(durable, undefined, { "content-type": "application/json" })).status, 401)
    assert.equal((await request(`${path}?notices=1`)).status, 401)
    assert.deepEqual(delivered, [])
    const response = await send(durable)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { delivered: 1 })
    assert.deepEqual(delivered, [notice])
  },
)

test("a members-only Drop logs a signed-out reader's browser error", async () => {
  const plugins = [vitehub({ host: "node", observability: { browserErrors: true } })].flat(Infinity)
  const plugin = (await Promise.all(plugins)).flat(Infinity).find((entry) => entry?.name === "vite-hub/browser-errors")
  const config = {}
  plugin.config(config)
  const route = "/_vitehub/browser-errors"
  const registration = config.nitro.handlers.find((entry) => entry.route === route && entry.method === "POST")
  const { default: handler } = await import(pathToFileURL(registration.handler).href)
  const logged = []
  const receiver = new H3().use(membersOnly).post(route, (event) => {
    event.req.context.log = {
      set() {},
      warn() {},
      error: (error, fields) => logged.push({ message: error.message, ...fields }),
    }
    return handler.fetch(event.req)
  })
  const origin = "https://drop.quiver.dk"
  const response = await receiver.fetch(
    new Request(`${origin}${route}`, {
      method: "POST",
      headers: { origin, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ kind: "nuxt", path: "/d/abc/plan", message: "Could not open this page" }),
    }),
  )
  assert.equal(response.status, 204)
  assert.deepEqual(logged, [
    { message: "Could not open this page", browserError: { kind: "nuxt", path: "/d/abc/plan", level: "error" } },
  ])
})

test("only raw board downloads reach the board's own view check without membership", async () => {
  const path = "/api/drops/abc/board"
  assert.equal((await request(path + "?raw&v=1")).status, 200)
  assert.equal((await request(path + "?v=1")).status, 401)
  assert.equal((await request(path + "?raw", "POST")).status, 401)
})
