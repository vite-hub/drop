import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { setImmediate } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { beforeAll, beforeEach, test, vi } from "vite-plus/test"
import { createCommentsHandler, defineCommentsPlugin, viteHubPageSessionHandler } from "vite-hub/comments/runtime"
import { migrate, state, who } from "../cost/harness.mjs"

const { default: comments } = await import("../../server/comments.ts")
const viteHubPackage = pathToFileURL(createRequire(import.meta.url).resolve("vite-hub/package.json"))
const { installConsolePill } = await import(new URL("./dist/console/runtime/server/pill.js", viteHubPackage).href)
const origin = "https://drop.example"
const page = "/drops/example"
const route = "/_vitehub/page/tools"
const cookie = "vitehub_session=1; better-auth.session_token=test-session"

beforeAll(() => migrate())

beforeEach(() => {
  state.who = { ...who, role: "admin" }
})

function fixture(cacheControl = "private, no-store", failure, credentials = cookie, siteVisitor) {
  const sessionRequests = []
  const app = {
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === route) {
        sessionRequests.push(request)
        return viteHubPageSessionHandler.fetch(request)
      }
      Object.assign(request, { context: { nitro: {} } })
      await setImmediate()
      return new Response("<!doctype html><html><body>Drop</body></html>", {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": cacheControl },
      })
    },
  }
  defineCommentsPlugin({
    comments,
    database: async () => state.db,
    siteVisitor,
    overlay: "/comments.js",
    pillSegments: siteVisitor
      ? []
      : [(nitroApp, options) => installConsolePill(nitroApp, { ...options, version: "0.4.0", content: true })],
  })(app)
  if (failure) {
    const registry = globalThis[Symbol.for("vitehub.page-tools")]
    const fail = async () => {
      throw new Error("injected page tools check failure")
    }
    if (failure === "tool") registry.tools.get(app).get("console").allowed = fail
    else registry.accounts.set(app, fail)
  }
  const navigate = () =>
    app.fetch(
      new Request(`${origin}${page}?vitehub=comments`, { headers: { accept: "text/html", cookie: credentials } }),
    )
  const session = () =>
    app.fetch(
      new Request(`${origin}${route}?page=${encodeURIComponent(page)}&open=comments`, {
        headers: { cookie: credentials, accept: "application/json", "sec-fetch-site": "same-origin" },
      }),
    )
  return { navigate, session, sessionRequests }
}

function embeddedSession(html) {
  const json = /Symbol\.for\("vitehub\.page-tools\.session"\)\]=(.*?)<\/script>/.exec(html)?.[1]
  return json === undefined ? undefined : JSON.parse(json)
}

test("a Drop admin without a Console session gets the same Comments session in HTML as from the tools route", async () => {
  const { navigate, session, sessionRequests } = fixture()
  const response = await navigate()
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  const html = await response.text()
  assert.match(html, /data-vitehub-page-tools/)
  assert.equal(sessionRequests.length, 1)
  assert.equal(sessionRequests[0].headers.get("cookie"), cookie)
  const toolsResponse = await session()
  assert.equal(toolsResponse.status, 200)
  const toolsSession = await toolsResponse.json()
  assert.deepEqual(
    toolsSession.tools.map(({ id }) => id),
    ["comments"],
  )
  assert.equal(toolsSession.account, undefined)
  assert.deepEqual(embeddedSession(html), { route, page, open: "comments", session: toolsSession })
  assert.match(html, /rel="modulepreload" href="\/comments\.js"/)
})

test.each(["tool", "account"])("a failed %s check leaves the tools request fallback intact", async (failure) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {})
  const { navigate, session } = fixture("private, no-store", failure)
  const html = await (await navigate()).text()
  assert.match(html, /data-vitehub-page-tools/)
  assert.equal(embeddedSession(html), undefined)
  assert.equal(logged.mock.calls.length, 1)
  const response = await session()
  assert.equal(response.status, 200)
  assert.deepEqual(
    (await response.json()).tools.map(({ id }) => id),
    ["comments"],
  )
})

test("pages marked for shared caching retain the loader but never embed a session", async () => {
  const { navigate } = fixture("public, max-age=300")
  const html = await (await navigate()).text()
  assert.match(html, /data-vitehub-page-tools/)
  assert.equal(embeddedSession(html), undefined)
})

test("a stale session cookie does not embed a tools session for a signed-out visitor", async () => {
  state.who = null
  const { navigate, session } = fixture()
  const html = await (await navigate()).text()
  assert.match(html, /data-vitehub-page-tools/)
  assert.equal(embeddedSession(html), undefined)
  assert.deepEqual(await (await session()).json(), { tools: [] })
})

test.each([
  { roles: ["console", "comments-read", "comments-write"], read: true, comment: true },
  { roles: ["console", "comments-read"], read: true, comment: false },
  { roles: ["console", "comments-read", "comments-write"], signedIn: true, read: true, comment: true },
  { roles: ["console"], read: false, comment: false },
  { kind: "guest", roles: ["comments-read", "comments-write"], read: false, comment: false },
  { kind: "guest", roles: ["comments-read", "comments-write"], signedIn: true, read: false, comment: false },
  { roles: null, read: false, comment: false },
])("toolbar and Comments API access for %j", async ({ kind = "member", roles, signedIn, read, comment }) => {
  state.who = signedIn ? who : null
  const credentials = "__Host-vitehub-site=test-session"
  const siteVisitor = async (request) =>
    roles && request.headers.get("cookie") === credentials
      ? { id: "visitor", name: "Site Visitor", kind, roles }
      : undefined
  const { session } = fixture(undefined, undefined, credentials, siteVisitor)
  const { tools } = await (await session()).json()
  assert.deepEqual(
    tools.map(({ id }) => id),
    read ? ["comments"] : [],
  )

  const api = createCommentsHandler({ comments, realtime: false })
  const response = await api.fetch(
    new Request(`${origin}/_vitehub/comments/session?page=${page}`, {
      headers: { cookie: credentials },
    }),
  )
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.equal(data.user?.name, signedIn ? who.name : roles && kind === "member" ? "Site Visitor" : undefined)
  assert.deepEqual(data.can, { read, comment, resolve: false, delete: false })
  const created = await api.fetch(
    new Request(`${origin}/_vitehub/comments/threads`, {
      method: "POST",
      headers: { cookie: credentials, origin, "content-type": "application/json" },
      body: JSON.stringify({ page, body: "Feedback on Drop's page" }),
    }),
  )
  if (comment) {
    assert.equal(created.ok, true, await created.clone().text())
    const { data: thread } = await created.json()
    assert.equal(thread.author.id, signedIn ? who.userId : "site-access:visitor")
    const resolve = await api.fetch(
      new Request(`${origin}/_vitehub/comments/threads/${thread.id}/resolve`, {
        method: "POST",
        headers: { cookie: credentials, origin },
      }),
    )
    assert.equal(resolve.status, 403)
  } else {
    assert.equal(created.status, 403)
    const upload = await api.fetch(
      new Request(`${origin}/_vitehub/comments/attachments`, {
        method: "POST",
        headers: { cookie: credentials, origin, "content-type": "application/json" },
        body: JSON.stringify({
          subject: { kind: "page", id: page },
          name: "image.png",
          type: "image/png",
          data: "AAAA",
        }),
      }),
    )
    assert.equal(upload.status, 403)
  }
  const pageThreads = await api.fetch(
    new Request(`${origin}/_vitehub/comments/threads?page=${page}`, {
      headers: { cookie: credentials },
    }),
  )
  assert.equal(pageThreads.status, read ? 200 : 403)
  for (const kind of ["drop", "site"]) {
    const listed = await api.fetch(
      new Request(`${origin}/_vitehub/comments/threads?subjectKind=${kind}&subjectId=example`, {
        headers: { cookie: credentials },
      }),
    )
    assert.equal(listed.status, 403)
  }
})
