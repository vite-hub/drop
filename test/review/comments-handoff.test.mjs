import assert from "node:assert/strict"
import { setImmediate } from "node:timers/promises"
import { beforeEach, test } from "vite-plus/test"
import { defineCommentsPlugin, viteHubPageSessionHandler } from "vite-hub/comments/runtime"
import { state, who } from "../cost/harness.mjs"

const { default: comments } = await import("../../server/comments.ts")
const origin = "https://drop.example"
const page = "/drops/example"
const route = "/_vitehub/page/tools"
const cookie = "vitehub_session=1; better-auth.session_token=test-session"

beforeEach(() => {
  state.who = { ...who, role: "admin" }
})

function fixture(cacheControl = "private, no-store") {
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
  defineCommentsPlugin({ comments, database: async () => undefined, overlay: "/comments.js", development: true })(app)
  const navigate = () =>
    app.fetch(new Request(`${origin}${page}?vitehub=comments`, { headers: { accept: "text/html", cookie } }))
  const session = () =>
    app.fetch(
      new Request(`${origin}${route}?page=${encodeURIComponent(page)}&open=comments`, {
        headers: { cookie, accept: "application/json", "sec-fetch-site": "same-origin" },
      }),
    )
  return { navigate, session, sessionRequests }
}

function embeddedSession(html) {
  const json = /Symbol\.for\("vitehub\.page-tools\.session"\)\]=(.*?)<\/script>/.exec(html)?.[1]
  return json === undefined ? undefined : JSON.parse(json)
}

test("an admitted navigation embeds the same Comments session as the tools route", async () => {
  const { navigate, session, sessionRequests } = fixture()
  const response = await navigate()
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  const html = await response.text()
  assert.match(html, /data-vitehub-page-tools/)
  const handoff = embeddedSession(html)
  assert.ok(handoff, "the loader can start Comments from the HTML")
  assert.equal(sessionRequests.length, 1)
  assert.equal(sessionRequests[0].headers.get("cookie"), cookie)
  assert.match(html, /rel="modulepreload" href="\/comments\.js"/)
  const toolsResponse = await session()
  assert.equal(toolsResponse.status, 200)
  const toolsSession = await toolsResponse.json()
  assert.deepEqual(
    toolsSession.tools.map(({ id }) => id),
    ["comments"],
  )
  assert.deepEqual(handoff, { route, page, open: "comments", session: toolsSession })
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
