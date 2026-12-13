import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { sql, state, migrate, reset, insertDrop, insertVersion, who, deferring, settle } from "../cost/harness.mjs"
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { default: visitHandler } = await import("../../server/api/drops/[id]/visit.post.ts")
const { default: cleanup } = await import("../../server/schedules/cleanup.ts")
const { DAY_MS } = await import("../../shared/expiry.ts")
const { CLIENT_IP_HEADERS, VIEWER_IP_HEADERS } = await import("../../shared/client-ip.ts")

migrate()
beforeEach(reset)

const now = Date.UTC(2026, 9, 20, 12)
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
const beacon = {
  "user-agent": CHROME,
  "sec-fetch-site": "same-origin",
  "sec-fetch-mode": "cors",
  "sec-fetch-dest": "empty",
}
const navigation = {
  "user-agent": CHROME,
  "sec-fetch-site": "none",
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
}
const reader = { ...who, userId: "reader", name: "Reader", email: "reader@example.com", actorName: "Reader" }
const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }

function request(path, { method = "GET", headers = {}, id } = {}) {
  const event = deferring(new Request(`https://drop.example${path}`, { method, headers }))
  event.context.log = { set() {}, error() {} }
  if (id) event.context.params = { id }
  return event
}
const open = async (id, as, version) => {
  state.who = as
  const detail = await detailHandler(request(`/api/drops/${id}${version ? `?v=${version}` : ""}`, { id }))
  await settle()
  return detail
}
const visit = (id, headers) => {
  state.who = null
  return visitHandler(request(`/api/drops/${id}/visit`, { method: "POST", id, headers }))
}
const viewsOf = async (id) => (await open(id, who)).views

test("each viewer counts once a day, across every version; the owner's own visits don't", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared", version: 2 })
  insertVersion("doc", 1)

  await open("doc", who)
  await open("doc", reader, 1)
  await open("doc", reader)
  await open("doc", agent)
  await open("doc", { ...agent, actorName: "Codex" })
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7" })
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7" })
  await visit("doc", { ...beacon, "x-forwarded-for": "203.0.113.9" })
  await visit("doc", { "user-agent": "Slackbot-LinkExpanding 1.0", "x-forwarded-for": "192.0.2.1" })
  assert.deepEqual(await viewsOf("doc"), { person: 1, anonymous: 2, agent: 2 })
  assert.deepEqual(
    (await open("doc", who, 1)).views,
    { person: 1, anonymous: 2, agent: 2 },
    "old versions show the doc's views",
  )
  assert.equal((await open("doc", reader)).views, undefined, "only the owner and admins see them")

  vi.advanceTimersByTime(DAY_MS)
  await open("doc", reader)
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7" })
  assert.deepEqual(await viewsOf("doc"), { person: 2, anonymous: 3, agent: 2 }, "the next day counts again")
})

test("on a VPS, forged X-Forwarded-For or cf-connecting-ip values don't add views", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared" })
  // nginx with $proxy_add_x_forwarded_for appends the address it sees to what the client sent.
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7" })
  await visit("doc", { ...beacon, "x-forwarded-for": "203.0.113.1, 198.51.100.7" })
  await visit("doc", { ...beacon, "x-forwarded-for": "203.0.113.2, 203.0.113.3,198.51.100.7" })
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7", "cf-connecting-ip": "203.0.113.4" })
  assert.deepEqual(await viewsOf("doc"), { person: 0, anonymous: 1, agent: 0 })
})

test("without a client IP header, views count by the runtime address, whatever headers the caller sends", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared" })
  state.clientIpHeader = ""
  const visitFrom = (ip, headers) => {
    state.who = null
    const event = request("/api/drops/doc/visit", { method: "POST", id: "doc", headers: { ...beacon, ...headers } })
    // Nitro's Cloudflare entry sets `ip` from cf-connecting-ip, and srvx from the socket elsewhere.
    Object.defineProperty(event.req, "ip", { value: ip })
    return visitHandler(event)
  }
  await visitFrom("198.51.100.7", {})
  await visitFrom("198.51.100.7", { "x-forwarded-for": "203.0.113.1" })
  await visitFrom("198.51.100.7", { "cf-connecting-ip": "203.0.113.2" })
  assert.deepEqual(await viewsOf("doc"), { person: 0, anonymous: 1, agent: 0 })
  await visitFrom("192.0.2.8", {})
  assert.deepEqual(await viewsOf("doc"), { person: 0, anonymous: 2, agent: 0 })
})

test("on Deno Deploy, visitors behind one edge peer count apart by the last X-Forwarded-For value", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared" })
  state.clientIpHeader = CLIENT_IP_HEADERS.deno ?? ""
  state.viewerIpHeader = VIEWER_IP_HEADERS.deno
  const visitThroughEdge = (headers) => {
    state.who = null
    const event = request("/api/drops/doc/visit", { method: "POST", id: "doc", headers: { ...beacon, ...headers } })
    // srvx sets `ip` from Deno's connection, which is the edge on Deno Deploy (nitrojs/nitro#4719).
    Object.defineProperty(event.req, "ip", { value: "34.120.0.1" })
    return visitHandler(event)
  }
  await visitThroughEdge({ "x-forwarded-for": "198.51.100.7" })
  await visitThroughEdge({ "x-forwarded-for": "192.0.2.8" })
  assert.deepEqual(await viewsOf("doc"), { person: 0, anonymous: 2, agent: 0 }, "two clients, one edge, one browser")
  await visitThroughEdge({ "x-forwarded-for": "203.0.113.1, 198.51.100.7" })
  await visitThroughEdge({ "x-forwarded-for": "203.0.113.2,192.0.2.8" })
  assert.deepEqual(
    await viewsOf("doc"),
    { person: 0, anonymous: 2, agent: 0 },
    "values the client sends don't add views",
  )
})

test("anonymous views distinguish IPv6 addresses in the same /64", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared" })
  await visit("doc", { ...beacon, "x-forwarded-for": "2001:db8:1:2::1" })
  await visit("doc", { ...beacon, "x-forwarded-for": "2001:db8:1:2::2" })
  assert.equal((await viewsOf("doc")).anonymous, 2)
})

test("anonymous visitors' ids last the day; the counts stay until the doc is deleted", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { visibility: "shared" })
  await visit("doc", { ...beacon, "x-forwarded-for": "198.51.100.7" })
  const [viewer] = sql.prepare("SELECT id FROM drop_viewers").all()
  assert.match(viewer.id, /^anon:[0-9a-f]{32}$/, "a hash, never the address")
  assert.doesNotMatch(viewer.id, /198/)

  await cleanup.run({ scheduledAt: new Date(now + DAY_MS) })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers").get().n, 0)
  assert.deepEqual(await viewsOf("doc"), { person: 0, anonymous: 1, agent: 0 })

  sql.prepare("DELETE FROM drops WHERE id = 'doc'").run()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_views").get().n, 0)
})

test("a raw file counts when opened, not when embedded; a doc's own images never count", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("photo", { visibility: "shared", kind: "image", blob_key: "photo.png" })
  insertDrop("doc", { visibility: "shared" })
  insertDrop("shot", { visibility: "shared", kind: "image", blob_key: "shot.png", parent_id: "doc" })
  const embedded = { "user-agent": CHROME, "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors" }
  await requireBlobAccess(request("/f/photo.png", { headers: embedded }), "photo.png")
  assert.deepEqual(await viewsOf("photo"), { person: 0, anonymous: 0, agent: 0 })
  const firstOpened = () =>
    sql.prepare("SELECT owner_first_opened_at FROM drops WHERE id = 'photo'").get().owner_first_opened_at
  assert.equal(firstOpened(), null)
  state.who = null
  await requireBlobAccess(request("/f/photo.png", { headers: navigation }), "photo.png")
  await requireBlobAccess(request("/f/shot.png", { headers: navigation }), "shot.png")
  await settle()
  assert.deepEqual(await viewsOf("photo"), { person: 0, anonymous: 1, agent: 0 })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_views WHERE drop_id = 'shot'").get().n, 0)
  assert.equal(firstOpened(), null)

  state.who = who
  await requireBlobAccess(request("/f/photo.png", { headers: navigation }), "photo.png")
  await settle()
  assert.equal(firstOpened(), now)
  assert.deepEqual(await viewsOf("photo"), { person: 0, anonymous: 1, agent: 0 })
})
