import { createCompressor } from "vite-hub/compress"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { runInNewContext, Script } from "node:vm"
import { H3Event } from "vite-hub/server"
import { calls, migrate, reset, insertDrop, objects, queries, sql, state, who } from "../cost/harness.mjs"
const { contentHost, contentOrigin, FRAME_HOST_HTML, onOwnOrigin } =
  await import("../../server/utils/content-origin.ts")
const isContentRequest = (event) => contentHost(event) === "content"
const { default: contentMiddleware } = await import("../../server/middleware/0.05.content-origin.ts")
const { default: membersOnly } = await import("../../server/middleware/0.2.members-only.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { default: openHandler } = await import("../../server/api/drops/[id]/open.get.ts")
const { appFilesGrant, isHashedAsset, serveAppFile } = await import("../../server/utils/app-files.ts")
const { APP_ARCHIVE_PATH } = await import("../../shared/types.ts")
const { publishApp } = await import("../../server/utils/drops.ts")
const { appLocation, appPageFor, buildProjectDocument, pageAt, pageUrl } =
  await import("../../shared/project-bundle.ts")
const { injectRuntime, OPAQUE_ORIGIN_SHIM } = await import("../../shared/plan-runtime.ts")
const { prependToHead } = await import("../../shared/html-head.ts")

migrate()
beforeEach(() => {
  reset()
  state.contentOrigin = "https://drop-usercontent.example"
  state.who = { userId: "owner", role: "member" }
  state.identities = { owner: state.who }
})

function request(url, { method = "GET", headers = {}, body } = {}) {
  const event = new H3Event(new Request(url, { method, headers, body }))
  event.context.log = { set() {}, error() {} }
  return event
}

test("the content origin is a second host, never Drop's own, and ignored when unset or invalid", async () => {
  assert.equal(await contentOrigin(request("https://drop.example/d/x"), "x"), "https://drop-usercontent.example")
  assert.equal(isContentRequest(request("https://drop.example/d/x")), false)
  assert.equal(isContentRequest(request("https://drop-usercontent.example/")), true)
  assert.equal(isContentRequest(request("https://drop-usercontent.example:8443/")), false)
  state.contentOrigin = "https://drop.example"
  assert.equal(await contentOrigin(request("https://drop.example/d/x"), "x"), null)
  state.contentOrigin = "http://localhost:3001"
  assert.equal(await contentOrigin(request("http://localhost:3000/d/x"), "x"), "http://localhost:3001")
  for (const value of ["", "not a url", "javascript:alert(1)", "javascript://*.x"]) {
    state.contentOrigin = value
    assert.equal(await contentOrigin(request("https://drop.example/d/x"), "x"), null)
    assert.equal(isContentRequest(request("https://drop-usercontent.example/")), false)
  }
})

test("a wildcard content origin gives every drop its own origin, named by a hash rather than its id", async () => {
  state.contentOrigin = "https://*.drop-usercontent.example"
  const id = "8f14e45f-ceea-4672-8e3b-6b1c2b0d5a11"
  const first = await contentOrigin(request("https://drop.example/d/x"), id)
  assert.match(first, /^https:\/\/[a-z2-7]{26}\.drop-usercontent\.example$/)
  assert.equal(await contentOrigin(request("https://drop.example/d/y"), id), first)
  assert.notEqual(await contentOrigin(request("https://drop.example/d/x"), "another-id"), first)
  assert.doesNotMatch(first, /8f14e45f/)
  assert.equal(isContentRequest(request(`${first}/index.html`)), true)
  for (const host of [
    "drop-usercontent.example",
    "evil.drop-usercontent.example",
    "a.b.drop-usercontent.example",
    "drop.example",
  ])
    assert.equal(isContentRequest(request(`https://${host}/`)), false, host)
  const response = await contentMiddleware(request(`${first}/about/`, { headers: { "sec-fetch-dest": "iframe" } }))
  assert.equal(response.status, 200)
  state.contentOrigin = "http://*.localhost:3000"
  assert.match(await contentOrigin(request("http://localhost:3000/d/x"), id), /^http:\/\/[a-z2-7]{26}\.localhost:3000$/)
})

test("a wildcard can sit inside the first label, one level under the zone, and matches nothing else there", async () => {
  state.contentOrigin = "https://*-drop.vitehub.dev"
  const id = "8f14e45f-ceea-4672-8e3b-6b1c2b0d5a11"
  const origin = await contentOrigin(request("https://drop.vitehub.dev/d/x"), id)
  assert.match(origin, /^https:\/\/[a-z2-7]{26}-drop\.vitehub\.dev$/)
  assert.equal(isContentRequest(request(`${origin}/`)), true)
  for (const host of [
    "drop.vitehub.dev",
    "vitehub.dev",
    "babysitter.vitehub.dev",
    "x-drop.vitehub.dev",
    "drop-usercontent.vitehub.dev",
    `${origin.slice(8, 34)}.vitehub.dev`,
  ])
    assert.equal(isContentRequest(request(`https://${host}/`)), false, host)
  assert.equal(
    await contentMiddleware(request("https://drop.vitehub.dev/", { headers: { "sec-fetch-dest": "document" } })),
    undefined,
  )
  for (const host of ["evil-drop.vitehub.dev", "x-drop.vitehub.dev", `${origin.slice(8, 20)}-drop.vitehub.dev`]) {
    const response = await contentMiddleware(request(`https://${host}/`, { headers: { "sec-fetch-dest": "document" } }))
    assert.equal(response?.status, 404, host)
  }
  state.contentOrigin = "https://*.usercontent.vitehub.dev"
  assert.equal(
    await contentMiddleware(
      request("https://evil.usercontent.vitehub.dev/", { headers: { "sec-fetch-dest": "document" } }),
    ),
    undefined,
  )
  for (const value of ["https://*.*.x.dev", "https://x.*.dev", "https://*", "ftp://*.x.dev", "https://*.x.dev/path"]) {
    state.contentOrigin = value
    assert.equal(await contentOrigin(request("https://drop.vitehub.dev/d/x"), id), null, value)
  }
})

test("the content origin blocks ViteHub routes including the legacy aliases", async () => {
  for (const prefix of ["/_vitehub", "/api/_vitehub"])
    for (const path of ["/comments/attachments/abc", "/realtime/presence/abc"])
      assert.equal((await contentMiddleware(request(`https://drop-usercontent.example${prefix}${path}`)))?.status, 404)
})

test("the content origin serves only the frame host, at any path, and nothing of Drop", async () => {
  for (const path of ["/", "/product/", "/api/me", "/d/abc", "/f/key.html"]) {
    const response = await contentMiddleware(
      request(`https://drop-usercontent.example${path}`, { headers: { "sec-fetch-dest": "iframe" } }),
    )
    assert.equal(response.status, 200, path)
    const html = await response.text()
    assert.match(html, /event\.source !== parent/)
    assert.doesNotMatch(html, /__NUXT__|_nuxt/)
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow")
    assert.match(response.headers.get("cache-control"), /public, max-age=300, stale-while-revalidate=/)
    const etag = response.headers.get("etag")
    assert.ok(etag)
    const notModified = await contentMiddleware(
      request(`https://drop-usercontent.example${path}`, {
        headers: { "sec-fetch-dest": "iframe", "if-none-match": etag },
      }),
    )
    assert.equal(notModified.status, 304, path)
    assert.equal(notModified.headers.get("etag"), etag)
    assert.equal(await notModified.text(), "")
    const stale = await contentMiddleware(
      request(`https://drop-usercontent.example${path}`, {
        headers: { "sec-fetch-dest": "iframe", "if-none-match": '"different"' },
      }),
    )
    assert.equal(stale.status, 200, path)
  }
  for (const [method, dest] of [
    ["GET", "empty"],
    ["GET", "script"],
    ["POST", "iframe"],
    ["DELETE", null],
  ]) {
    const response = await contentMiddleware(
      request("https://drop-usercontent.example/data.json", {
        method,
        headers: dest ? { "sec-fetch-dest": dest } : {},
      }),
    )
    assert.equal(response.status, 404, `${method} ${dest}`)
  }
  assert.equal(await contentMiddleware(request("https://drop.example/d/abc")), undefined)
  state.contentOrigin = ""
  assert.equal(await contentMiddleware(request("https://drop-usercontent.example/")), undefined)
})

test("the content host is the one the browser asked for when ViteHub puts the public URL in event.url", async () => {
  const behindPublicUrl = (url, init) => {
    const event = request(url, init)
    event.url = new URL(`${event.url.pathname}${event.url.search}`, "https://drop.example")
    return event
  }
  const frame = { headers: { "sec-fetch-dest": "iframe" } }
  const response = await contentMiddleware(behindPublicUrl("https://drop-usercontent.example/d/abc", frame))
  assert.equal(response?.status, 200)
  assert.match(await response.text(), /event\.source !== parent/)
  assert.equal(await contentOrigin(behindPublicUrl("https://drop-usercontent.example/"), "x"), null)
  assert.equal(await contentMiddleware(behindPublicUrl("https://drop.example/d/abc", frame)), undefined)
  assert.equal(
    await contentOrigin(behindPublicUrl("https://drop.example/d/x"), "x"),
    "https://drop-usercontent.example",
  )

  state.contentOrigin = "https://*.drop-usercontent.example"
  const own = await contentOrigin(behindPublicUrl("https://drop.example/d/x"), "x")
  assert.equal(await onOwnOrigin(behindPublicUrl(`${own}/`), "x"), true)
  assert.equal(await onOwnOrigin(behindPublicUrl(`${own}/`), "another-id"), false)
  assert.equal((await contentMiddleware(behindPublicUrl(`${own}/about/`, frame)))?.status, 200)
})

// The page tools helpers aren't a public export, so find them by name in the build of @vite-hub/comments, which puts
// the pill on pages since vite-hub/vitehub#5419.
async function viteHubPageTools() {
  const { readdir, readFile } = await import("node:fs/promises")
  const dist = new URL("../../node_modules/@vite-hub/comments/dist/", import.meta.url)
  for (const file of await readdir(dist)) {
    if (!file.endsWith(".js")) continue
    if (!(await readFile(new URL(file, dist), "utf8")).includes("function installViteHubPageTools")) continue
    const exports = Object.values(await import(new URL(file, dist).href))
    const install = exports.find((value) => value.name === "installViteHubPageTools")
    const register = exports.find((value) => value.name === "registerViteHubPageTool")
    if (install && register) return { install, register }
  }
  throw new Error("the page tools build of @vite-hub/comments moved")
}

test("ViteHub adds no page tools to the frame host, so Firefox keeps an app's import map", async () => {
  const { install, register } = await viteHubPageTools()
  const respond = async (request) => {
    const event = new H3Event(request)
    event.context.log = { set() {}, error() {} }
    return (
      (await contentMiddleware(event)) ??
      new Response("<!doctype html><html><body></body></html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    )
  }
  const nitroApp = { fetch: respond }
  register(nitroApp, { id: "console", label: "Console", script: "/_vitehub/assets/tool.js", allowed: () => true })
  install(nitroApp)
  const page = (url) =>
    nitroApp.fetch(new Request(url, { headers: { accept: "text/html", "sec-fetch-dest": "iframe" } }))
  // The same wrapper still adds its loader to a page without the mark, so the check below can fail.
  assert.match(await (await page("https://drop.example/")).text(), /<script type="module"[^>]*data-vitehub-page-tools/)
  const host = await (await page("https://drop-usercontent.example/")).text()
  assert.doesNotMatch(host, /type="module"/)
  assert.equal(host, FRAME_HOST_HTML)
})

test("apps and HTML docs carry the content origin; other kinds don't", async () => {
  insertDrop("page", { kind: "html", filename: "page.html", blob_key: "page.html" })
  insertDrop("notes")
  insertDrop("app", { kind: "app", filename: "app", blob_key: null })
  for (const [id, expected] of [
    ["page", "https://drop-usercontent.example"],
    ["notes", undefined],
    ["app", "https://drop-usercontent.example"],
  ]) {
    const event = request(`https://drop.example/api/drops/${id}`)
    event.context.params = { id }
    assert.equal((await detailHandler(event)).contentOrigin, expected, id)
  }
  state.contentOrigin = ""
  const event = request("https://drop.example/api/drops/app")
  event.context.params = { id: "app" }
  assert.equal((await detailHandler(event)).contentOrigin, undefined)
})

test("an app's own origin serves its files to a frame holding its grant, and to nobody else", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  try {
    insertDrop("app", { kind: "app", filename: "app/", blob_key: null })
    insertDrop("other", { kind: "app", filename: "other/", blob_key: null })
    const font = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0xff, 0x00])
    for (const [path, body] of [
      ["index.html", '<script type="module" src="/_nuxt/entry.js"></script>'],
      ["_nuxt/entry.js", "export default 1"],
      ["_nuxt/B0nDsZtt.js", "export default 2"],
      ["_nuxt/inter.woff2", font],
      ["docs/index.html", "<p>Docs</p>"],
    ]) {
      const key = `apps/app/publish-1/${path}`
      objects.set(key, { body: new Blob([body]), uploadedAt: new Date() })
      sql
        .prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, ?)")
        .run("app", path, key, typeof body === "string" ? body.length : body.byteLength)
    }

    const detailEvent = request("https://drop.example/api/drops/app")
    detailEvent.context.params = { id: "app" }
    const detail = await detailHandler(detailEvent)
    assert.match(detail.contentOrigin, /^https:\/\/[a-z2-7]{26}-drop\.example$/)
    assert.equal(detail.files, undefined, "no file's text, its pages' included: the frame reads them on the origin")
    assert.deepEqual(detail.paths, [
      "_nuxt/B0nDsZtt.js",
      "_nuxt/entry.js",
      "_nuxt/inter.woff2",
      "docs/index.html",
      "index.html",
    ])
    assert.equal(detail.sizes["_nuxt/inter.woff2"], font.byteLength)
    assert.match(detail.contentGrant, /^[\w-]+$/)

    const origin = detail.contentOrigin
    const load = (path, { grant = detail.contentGrant, dest = "script", headers = {} } = {}) =>
      contentMiddleware(
        request(`${origin}${path}`, {
          headers: {
            ...(dest ? { "sec-fetch-dest": dest } : {}),
            ...(grant ? { cookie: `theme=dark; drop_grant=${grant}` } : {}),
            ...headers,
          },
        }),
      )

    const script = await load("/_nuxt/entry.js")
    assert.equal(script.status, 200)
    assert.equal(await script.text(), "export default 1")
    assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8")
    assert.equal(script.headers.get("x-content-type-options"), "nosniff")
    assert.equal(
      script.headers.get("cache-control"),
      "private, max-age=0, must-revalidate",
      "a name the next version may reuse",
    )
    const etag = script.headers.get("etag")
    assert.equal((await load("/_nuxt/entry.js", { headers: { "if-none-match": etag } })).status, 304)
    // What the frame host reads for the viewer, as a fetch: the page itself, for the grant only.
    const home = await load("/index.html", { dest: "empty" })
    const unmarked = await load("/index.html", { dest: null, headers: { "x-drop-read": "page" } })
    assert.equal(await unmarked.text(), '<script type="module" src="/_nuxt/entry.js"></script>', "no Sec-Fetch-Dest")
    assert.equal(home.status, 200)
    assert.equal(await home.text(), '<script type="module" src="/_nuxt/entry.js"></script>')
    assert.equal(await (await load("/docs/index.html", { dest: "empty" })).text(), "<p>Docs</p>")
    assert.equal((await load("/index.html", { dest: "empty", grant: null })).status, 404, "no grant, no page")
    const chunk = await load("/_nuxt/B0nDsZtt.js")
    assert.equal(chunk.headers.get("cache-control"), "private, max-age=31536000, immutable", "a hashed name")

    // A page's files share one lookup of the app's files: loading more asks the database nothing.
    const asked = queries.length
    const loads = await Promise.all(["/_nuxt/entry.js", "/_nuxt/B0nDsZtt.js", "/docs/"].map((path) => load(path)))
    assert.deepEqual(
      loads.map((response) => response.status),
      [200, 200, 200],
    )
    assert.equal(queries.length, asked)
    // A file published since the kept lookup is found: a path it lacks looks again.
    objects.set("apps/app/publish-2/late.js", { body: new Blob(["late"]), uploadedAt: new Date() })
    sql
      .prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, ?)")
      .run("app", "late.js", "apps/app/publish-2/late.js", 4)
    assert.equal(await (await load("/late.js")).text(), "late")

    const woff = await load("/_nuxt/inter.woff2", { dest: "font" })
    assert.equal(woff.headers.get("content-type"), "font/woff2")
    assert.deepEqual(new Uint8Array(await woff.arrayBuffer()), font, "binary files come back byte for byte")
    // Firefox resumes a video mid-file, and stops with a network error unless the answer starts where it asked.
    const served = calls.serve
    const tail = await load("/_nuxt/inter.woff2", { dest: "video", headers: { range: "bytes=4-" } })
    assert.equal(calls.serve, served + 1, "ViteHub serves the bytes")
    assert.equal(tail.status, 206)
    assert.equal(tail.headers.get("content-range"), "bytes 4-5/6")
    assert.equal(tail.headers.get("content-type"), "font/woff2")
    assert.equal(tail.headers.get("x-robots-tag"), "noindex, nofollow")
    assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), font.slice(4))
    state.failServe = true
    const down = await load("/_nuxt/inter.woff2", { dest: "font" })
    assert.equal(down.status, 503, "a store failing is brief, so no cacheable 404")
    assert.equal(down.headers.get("cache-control"), "no-store")
    state.failServe = false
    assert.equal(
      await (await load("/docs/", { dest: "empty" })).text(),
      "<p>Docs</p>",
      "a folder serves its index.html",
    )

    assert.equal((await load("/_nuxt/entry.js", { grant: null })).status, 404, "no grant, no file")
    assert.equal((await load("/_nuxt/missing.js")).status, 404)
    assert.match(
      await (await load("/_nuxt/entry.js", { dest: "iframe" })).text(),
      /document\.write/,
      "frames get the host",
    )

    const otherEvent = request("https://drop.example/api/drops/other")
    otherEvent.context.params = { id: "other" }
    const other = await detailHandler(otherEvent)
    assert.equal((await load("/_nuxt/entry.js", { grant: other.contentGrant })).status, 404, "another app's grant")
    assert.equal((await load("/_nuxt/entry.js", { grant: `${detail.contentGrant}x` })).status, 404, "a changed grant")

    // The kept lookup lasts a few seconds, so the Trash shows once it runs out.
    sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = 'app'").run(Date.now())
    const now = Date.now
    Date.now = () => now() + 10_000
    try {
      assert.equal((await load("/_nuxt/entry.js")).status, 404, "nothing once it's in the Trash")
    } finally {
      Date.now = now
    }
  } finally {
    state.authSecret = undefined
  }
})

/** Workers evaluates ranges and validators; a standard Cache API returns the stored response unchanged. */
function edgeCache({ cloudflare = true } = {}) {
  const kept = new Map()
  const puts = []
  const cache = {
    async match(request) {
      const response = kept.get(request.url)
      if (!response) return undefined
      if (!cloudflare) return response.clone()
      const etag = response.headers.get("etag")
      if (etag && request.headers.get("if-none-match") === etag)
        return new Response(null, { status: 304, headers: { etag } })
      const range = /^bytes=(\d+)-$/.exec(request.headers.get("range") ?? "")
      if (range) {
        const body = await response.clone().arrayBuffer()
        const start = Number(range[1])
        const headers = new Headers(response.headers)
        headers.set("Content-Range", `bytes ${start}-${body.byteLength - 1}/${body.byteLength}`)
        headers.set("Content-Length", String(body.byteLength - start))
        return new Response(body.slice(start), { status: 206, headers })
      }
      return response.clone()
    },
    put(request, response) {
      const put = (async () => {
        const body = await response.arrayBuffer()
        kept.set(request.url, new Response(body, { status: response.status, headers: response.headers }))
      })()
      puts.push(put)
      return put
    },
  }
  return {
    kept,
    cache,
    settled: () => Promise.all(puts),
    caches: { ...(cloudflare ? { default: cache } : {}), open: async () => cache },
  }
}

test("an app's files are read from storage once per location, and each read from the cache checks the grant", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  const edge = edgeCache()
  globalThis.caches = edge.caches
  try {
    insertDrop("cached-app", { kind: "app", filename: "cached-app/", blob_key: null })
    for (const [path, body] of [
      ["_nuxt/B0nDsZtt.js", "export default 3"],
      ["_nuxt/entry.js", "export default 4"],
    ]) {
      objects.set(`apps/cached-app/u1/${path}`, { body: new Blob([body]), uploadedAt: new Date() })
      sql
        .prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, ?)")
        .run("cached-app", path, `apps/cached-app/u1/${path}`, body.length)
    }
    const detailEvent = request("https://drop.example/api/drops/cached-app")
    detailEvent.context.params = { id: "cached-app" }
    const detail = await detailHandler(detailEvent)
    const load = (path, { grant = detail.contentGrant, method = "GET", headers = {} } = {}) =>
      contentMiddleware(
        request(`${detail.contentOrigin}${path}`, {
          method,
          headers: { "sec-fetch-dest": "script", ...(grant ? { cookie: `drop_grant=${grant}` } : {}), ...headers },
        }),
      )

    const reads = calls.serve
    const first = await load("/_nuxt/B0nDsZtt.js")
    assert.equal(await first.text(), "export default 3")
    await edge.settled()
    assert.equal(edge.kept.size, 1)
    assert.equal(
      [...edge.kept.values()][0].headers.get("cache-control"),
      "public, max-age=31536000, immutable",
      "the cache may keep it; the browser still gets a private answer",
    )

    const again = await load("/_nuxt/B0nDsZtt.js")
    assert.equal(calls.serve, reads + 1, "the second load leaves storage alone")
    assert.equal(again.status, 200)
    assert.equal(await again.text(), "export default 3")
    assert.equal(again.headers.get("cache-control"), "private, max-age=31536000, immutable")
    assert.equal(again.headers.get("content-type"), "text/javascript; charset=utf-8")
    assert.equal(again.headers.get("x-robots-tag"), "noindex, nofollow")
    const etag = again.headers.get("etag")
    assert.ok(etag)
    assert.equal((await load("/_nuxt/B0nDsZtt.js", { headers: { "if-none-match": etag } })).status, 304)

    // A name the next version may reuse is still kept: its blob key changes with every upload.
    const read = await load("/_nuxt/entry.js")
    await read.text()
    await edge.settled()
    const entry = await load("/_nuxt/entry.js")
    assert.equal(await entry.text(), "export default 4")
    assert.equal(entry.headers.get("cache-control"), read.headers.get("cache-control"), "the browser's rule stays")
    assert.notEqual(entry.headers.get("cache-control"), "private, max-age=31536000, immutable")
    assert.equal(calls.serve, reads + 2)

    assert.equal((await load("/_nuxt/B0nDsZtt.js", { grant: null })).status, 404, "kept, but no grant, no file")
    assert.equal((await load("/_nuxt/B0nDsZtt.js", { grant: `${detail.contentGrant}x` })).status, 404)
    const head = await load("/_nuxt/B0nDsZtt.js", { method: "HEAD" })
    assert.equal(head.status, 200)
    assert.equal(head.body, null)
    for (const name of ["content-type", "content-length", "etag", "cache-control"])
      assert.equal(head.headers.get(name), again.headers.get(name), name)
    await edge.settled()
    assert.equal(edge.kept.size, 2, "HEAD keeps nothing")
  } finally {
    delete globalThis.caches
    state.authSecret = undefined
  }
})

async function cachedAppFor(id, paths) {
  state.contentOrigin = "https://*-drop.example.test"
  state.authSecret = "test-secret"
  insertDrop(id, { kind: "app", filename: `${id}/`, blob_key: null })
  for (const path of paths) {
    const blobKey = `apps/${id}/u1/${path}`
    objects.set(blobKey, { body: new Blob(["0123456789"]), uploadedAt: new Date() })
    sql.prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, 10)").run(id, path, blobKey)
  }
  const event = request(`https://drop.example/api/drops/${id}`)
  event.context.params = { id }
  const detail = await detailHandler(event)
  return {
    detail,
    origin: detail.contentOrigin,
    load: (path, headers = {}, now = Date.now()) =>
      serveAppFile(
        request(`${detail.contentOrigin}/${path}`, {
          headers: { cookie: `drop_grant=${detail.contentGrant}`, ...headers },
        }),
        now,
      ),
  }
}

async function openApp(id, mode) {
  const event = request(
    `https://drop.example/api/drops/${id}/open?${new URLSearchParams({ mode, path: "/guide#top" })}`,
  )
  event.context.params = { id }
  await membersOnly(event)
  return openHandler(event)
}

test("signed-out readers on a members-only instance can launch public apps but not private ones", async ({
  onTestFinished,
}) => {
  onTestFinished(() => {
    state.members = ""
  })
  state.members = "github-org:acme"
  state.who = null
  await cachedAppFor("public-launch", ["index.html"])
  for (const mode of ["app", "isolated"]) assert.equal((await openApp("public-launch", mode)).status, 303)
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'public-launch'").run()
  await assert.rejects(() => openApp("public-launch", "app"), { status: 404 })
})

test("Free apps stay in the viewer even with a valid grant and a warm file cache", async () => {
  state.quotasEnabled = true
  const { detail, load } = await cachedAppFor("free-app", ["index.html"])
  assert.equal(detail.standaloneApp, undefined)
  await assert.rejects(() => openApp("free-app", "app"), { status: 404 })
  assert.equal((await load("index.html")).status, 200)
  for (const mode of ["app", "isolated"]) {
    const origin = await contentOrigin(request("https://drop.example/"), "free-app", mode)
    const response = await contentMiddleware(
      request(origin + "/", {
        headers: { cookie: `__Host-drop_grant=${detail.contentGrant}`, "sec-fetch-dest": "document" },
      }),
    )
    assert.equal(response.status, 404)
  }
})

test("a public app uses the owner's Pro plan and still requires a viewer grant", async () => {
  state.quotasEnabled = true
  sql.prepare("UPDATE user SET plan = 'pro' WHERE id = 'owner'").run()
  state.who = null
  const { detail } = await cachedAppFor("pro-app", ["index.html", "worker.js"])
  assert.ok(detail.standaloneApp)
  for (const mode of ["app", "isolated"]) {
    const origin = await contentOrigin(request("https://drop.example/"), "pro-app", mode)
    const launch = await openApp("pro-app", mode)
    assert.equal(launch.status, 303)
    const launcher = new URL(launch.headers.get("location"))
    const fragment = new URLSearchParams(launcher.hash.slice(1))
    assert.equal(fragment.get("path"), "/guide#top")
    const launchPage = await contentMiddleware(request(launcher.origin + launcher.pathname))
    const script = /<script>([\s\S]+)<\/script>/.exec(await launchPage.text())[1]
    const redeem = (source, grant = fragment.get("grant")) =>
      contentMiddleware(request(`${origin}/?__drop_open`, { method: "POST", body: grant, headers: { origin: source } }))
    assert.equal((await redeem(origin)).status, 404)
    assert.equal((await redeem(launcher.origin, "invalid")).status, 404)
    const window = {}
    let accepted
    let navigated
    await runInNewContext(script, {
      URLSearchParams,
      window,
      top: window,
      location: { hash: launcher.hash, replace: (target) => (navigated = target) },
      fetch: async (target, options) => {
        assert.equal(target, origin + "/?__drop_open")
        assert.equal(options.credentials, "include")
        accepted = await redeem(launcher.origin, options.body)
        return accepted
      },
    })
    assert.equal(navigated, origin + "/guide#top")
    assert.equal(accepted.status, 204)
    assert.equal(accepted.headers.get("access-control-allow-origin"), launcher.origin)
    const cookie = accepted.headers.get("set-cookie")
    assert.match(cookie, /^__Host-drop_grant=.*; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/)
    assert.equal((await contentMiddleware(request(origin + "/"))).status, 404)
    const headers = { cookie: cookie.split(";")[0] }
    const worker = await contentMiddleware(request(origin + "/worker.js", { headers }))
    assert.equal(worker.status, 200)
    assert.equal(worker.headers.get("Cross-Origin-Embedder-Policy"), mode === "isolated" ? "require-corp" : null)
    assert.equal(worker.headers.get("Cross-Origin-Resource-Policy"), mode === "isolated" ? "same-origin" : null)
    assert.equal((await contentMiddleware(request(origin + "/missing.js", { headers }))).status, 404)
  }
  sql.prepare("UPDATE user SET plan = 'free' WHERE id = 'owner'").run()
  await assert.rejects(() => openApp("pro-app", "isolated"), { status: 404 })
  const isolated = await contentOrigin(request("https://drop.example/"), "pro-app", "isolated")
  const expired = request(isolated + "/", { headers: { cookie: `__Host-drop_grant=${detail.contentGrant}` } })
  assert.equal(await serveAppFile(expired, Date.now() + 6000, "isolated"), null)
})

test("a wildcard spanning different sites still supports the viewer, but not standalone launches", async () => {
  state.authSecret = "test-secret"
  state.contentOrigin = "https://*-drop.test"
  insertDrop("cross-site", { kind: "app", filename: "app/", blob_key: null })
  const event = request("https://drop.example/api/drops/cross-site")
  event.context.params = { id: "cross-site" }
  const detail = await detailHandler(event)
  assert.ok(detail.contentGrant)
  assert.equal(detail.standaloneApp, undefined)
  await assert.rejects(() => openApp("cross-site", "app"), { status: 404 })
})

test("hashes without digits keep their browser policy on storage reads and cache hits", async () => {
  const edge = edgeCache()
  globalThis.caches = edge.caches
  try {
    const paths = ["_nuxt/CWeqyEg_.js", "_nuxt/BPFKiSqj.js", "_nuxt/zHU-kgrs.js"]
    const { load } = await cachedAppFor("digit-free-hashes", paths)
    const reads = calls.serve
    for (const path of paths) {
      for (let pass = 0; pass < 2; pass++) {
        const response = await load(path)
        assert.equal(response.headers.get("cache-control"), "private, max-age=31536000, immutable", path)
        assert.equal(await response.text(), "0123456789")
        await edge.settled()
      }
    }
    assert.equal(calls.serve, reads + paths.length, "the second load of each hash uses the edge cache")
  } finally {
    delete globalThis.caches
    state.authSecret = undefined
  }
})

test("mutable asset names revalidate on storage reads, cache hits, and after republishing", async () => {
  const edge = edgeCache()
  globalThis.caches = edge.caches
  try {
    const paths = [
      "assets/darkMode.js",
      "assets/siteLogo.svg",
      "assets/logoIcon.svg",
      "assets/logoDark.svg",
      "assets/readFile.js",
      "assets/CSSReset.css",
    ]
    const { load } = await cachedAppFor("mutable-assets", paths)
    const check = async (path, body, now) => {
      const response = await load(path, {}, now)
      assert.equal(response.headers.get("cache-control"), "private, max-age=0, must-revalidate", path)
      assert.equal(await response.text(), body)
      await edge.settled()
    }
    for (const path of paths) await check(path, "0123456789")
    const reads = calls.serve
    for (const path of paths) await check(path, "0123456789")
    assert.equal(calls.serve, reads, "warm reads use immutable blob keys without an immutable browser policy")

    for (const path of paths) {
      const blobKey = `apps/mutable-assets/u2/${path}`
      objects.set(blobKey, { body: new Blob(["abcdefghij"]), uploadedAt: new Date() })
      sql
        .prepare("UPDATE drop_files SET blob_key = ? WHERE drop_id = ? AND path = ?")
        .run(blobKey, "mutable-assets", path)
    }
    const later = Date.now() + 10_000
    for (const path of paths) await check(path, "abcdefghij", later)
    for (const path of paths) await check(path, "abcdefghij", later)
    assert.equal(calls.serve, reads + paths.length, "each new publication has its own cache entry")
  } finally {
    delete globalThis.caches
    state.authSecret = undefined
  }
})

test("Compress leaves blob byte ranges intact even for compressible app files", async () => {
  const { load, origin } = await cachedAppFor("range-css", ["style.css"])
  const headers = { range: "bytes=4-", "accept-encoding": "gzip" }
  const partial = await load("style.css", headers)
  const compressor = createCompressor({ threshold: 0 })
  const response = await compressor.respond(new Request(origin + "/style.css", { headers }), partial)
  assert.equal(response, partial)
  assert.equal(response.status, 206)
  assert.equal(response.headers.get("content-range"), "bytes 4-9/10")
  assert.equal(await response.text(), "456789")
})

test("a warmed cache preserves stale and matching If-Range validators after republishing", async () => {
  const edge = edgeCache()
  globalThis.caches = edge.caches
  try {
    const { load } = await cachedAppFor("conditional-range", ["video.mp4"])
    const first = await load("video.mp4")
    const oldEtag = first.headers.get("etag")
    await first.text()
    await edge.settled()
    const blobKey = "apps/conditional-range/u2/video.mp4"
    objects.set(blobKey, { body: new Blob(["abcdefghij"]), uploadedAt: new Date() })
    sql.prepare("UPDATE drop_files SET blob_key = ? WHERE drop_id = ?").run(blobKey, "conditional-range")
    const later = Date.now() + 10_000
    const current = await load("video.mp4", {}, later)
    const etag = current.headers.get("etag")
    assert.notEqual(etag, oldEtag)
    await current.text()
    await edge.settled()

    const tail = await load("video.mp4", { range: "bytes=4-" }, later)
    assert.equal(tail.status, 206)
    assert.equal(await tail.text(), "efghij")
    const stale = await load("video.mp4", { range: "bytes=4-", "if-range": oldEtag }, later)
    assert.equal(stale.status, 200)
    assert.equal(stale.headers.get("content-range"), null)
    assert.equal(await stale.text(), "abcdefghij")
    const matching = await load("video.mp4", { range: "bytes=4-", "if-range": etag }, later)
    assert.equal(matching.status, 206)
    assert.equal(matching.headers.get("content-range"), "bytes 4-9/10")
    assert.equal(await matching.text(), "efghij")
  } finally {
    delete globalThis.caches
    state.authSecret = undefined
  }
})

test("a standard Cache API cannot replace storage's range and conditional handling", async () => {
  const edge = edgeCache({ cloudflare: false })
  globalThis.caches = edge.caches
  try {
    const { load, origin } = await cachedAppFor("standard-cache", ["video.mp4"])
    const blobKey = "apps/standard-cache/u1/video.mp4"
    const etag = `"${blobKey}"`
    const url = `${origin}/_drop-app-files/${encodeURIComponent(blobKey)}`
    await edge.cache.put(new Request(url), new Response("0123456789", { headers: { etag, "content-length": "10" } }))
    for (const headers of [{ range: "bytes=4-" }, { "if-none-match": etag }]) {
      const stored = await edge.cache.match(new Request(url, { headers }))
      assert.equal(stored.status, 200, "a standard cache ignores ranges and validators")
      assert.equal(await stored.text(), "0123456789")
    }
    const tail = await load("video.mp4", { range: "bytes=4-" })
    assert.equal(tail.status, 206)
    assert.equal(tail.headers.get("content-range"), "bytes 4-9/10")
    assert.equal(await tail.text(), "456789")
    assert.equal((await load("video.mp4", { "if-none-match": etag })).status, 304)
    assert.equal(await (await load("video.mp4")).text(), "0123456789")
    assert.equal(await (await load("video.mp4")).text(), "0123456789")
    await edge.settled()
    assert.equal(calls.serve, 4, "standard-cache runtimes keep the existing storage path")
    assert.equal(edge.kept.size, 1, "standard-cache runtimes do not populate this cache")
  } finally {
    delete globalThis.caches
    state.authSecret = undefined
  }
})

/**
 * App `id`, with one file, and a load of that file on the app's own origin with the grant `state.who` got opening it.
 * Each test names its own app: an isolate keeps an app's files for each grant, across tests.
 */
async function appFor(id, drop) {
  insertDrop(id, { kind: "app", filename: `${id}/`, blob_key: null, ...drop })
  objects.set(`apps/${id}/1/entry.js`, { body: new Blob(["export default 1"]), uploadedAt: new Date() })
  sql
    .prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, 'entry.js', ?, 16)")
    .run(id, `apps/${id}/1/entry.js`)
  const detailEvent = request(`https://drop.example/api/drops/${id}`)
  detailEvent.context.params = { id }
  const detail = await detailHandler(detailEvent)
  return async (later = 0) => {
    const now = Date.now
    // Past the few seconds an isolate keeps an app's files.
    Date.now = () => now() + later
    try {
      return (
        await contentMiddleware(
          request(`${detail.contentOrigin}/entry.js`, {
            headers: { "sec-fetch-dest": "script", cookie: `drop_grant=${detail.contentGrant}` },
          }),
        )
      ).status
    } finally {
      Date.now = now
    }
  }
}

test("an app's files stop for someone taken off its team, though their grant hasn't run out", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  state.teams = true
  try {
    sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
    sql.prepare("INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme')").run()
    insertDrop("folder", {
      kind: "folder",
      filename: "folder",
      blob_key: null,
      share: "team",
      team_folder: 1,
      team_id: "acme",
    })
    const mate = { userId: "mate", role: "member", actorKind: "browser", teams: { acme: "member" } }
    state.who = state.identities.mate = mate
    const load = await appFor("team-app", { parent_id: "folder", share: "team" })
    assert.equal(await load(), 200)
    state.identities.mate = { ...mate, teams: {} }
    assert.equal(await load(10_000), 404)
  } finally {
    state.authSecret = undefined
  }
})

test("an app's files stop once it's made private", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  try {
    state.who = null
    const load = await appFor("public-app", { share: "public" })
    assert.equal(await load(), 200, "a visitor signed out opens a public app")
    sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'public-app'").run()
    assert.equal(await load(10_000), 404)
  } finally {
    state.authSecret = undefined
  }
})

test("a server app runs on an origin of its own, whose archive and command answer only a grant to someone who may view it", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  const runtime = mkdtempSync(join(tmpdir(), "drop-server-app-"))
  mkdirSync(join(runtime, "__drop"))
  writeFileSync(join(runtime, "__drop/runner.js"), "start()")
  writeFileSync(
    join(runtime, "__drop/headers.json"),
    JSON.stringify({ "/__drop/runner.js": { "content-type": "text/javascript; charset=utf-8" } }),
  )
  state.serverAppRuntimeDir = runtime
  try {
    const server = { command: ["node", "server/index.mjs"], env: { MODE: "demo" } }
    insertDrop("server-app", {
      kind: "app",
      filename: "server-app/",
      blob_key: "apps/server-app/u1/archive",
      server: JSON.stringify(server),
      share: "private",
    })
    const detailEvent = request("https://drop.example/api/drops/server-app")
    detailEvent.context.params = { id: "server-app" }
    const detail = await detailHandler(detailEvent)
    assert.deepEqual(detail.server, server)
    assert.equal(detail.paths, undefined, "it lists no files")
    assert.equal(detail.serverOrigin, await contentOrigin(detailEvent, "server-app", "server"))
    assert.notEqual(detail.serverOrigin, detail.contentOrigin)
    const load = (origin, grant, path = `/${APP_ARCHIVE_PATH}`) =>
      contentMiddleware(
        request(`${origin}${path}`, {
          headers: { "sec-fetch-dest": "empty", ...(grant && { "x-drop-grant": grant }) },
        }),
      )
    const own = await load(detail.serverOrigin, detail.contentGrant)
    assert.equal(own.status, 200)
    assert.equal(own.headers.get("cache-control"), "private, no-store")
    assert.equal(await own.text(), "# Source")
    assert.deepEqual(
      await (await load(detail.serverOrigin, detail.contentGrant, "/__drop/server.json")).json(),
      { ...server, viewer: "https://drop.example" },
      "the runner talks only to a viewer on the Drop that gave the grant",
    )
    assert.equal((await load(detail.serverOrigin, undefined)).status, 404, "the grant goes in a header, never a cookie")
    assert.equal((await load(detail.contentOrigin, detail.contentGrant)).status, 404)
    assert.equal((await load(await contentOrigin(detailEvent, "other", "server"), detail.contentGrant)).status, 404)
    state.identities.stranger = { userId: "stranger", role: "member" }
    const event = request(detail.serverOrigin)
    for (const reader of [null, state.identities.stranger])
      assert.equal((await load(detail.serverOrigin, appFilesGrant(event, "server-app", reader))).status, 404)

    const runner = await contentMiddleware(
      request(`${detail.serverOrigin}/todos?done=1`, { headers: { "sec-fetch-dest": "iframe" } }),
    )
    assert.equal(runner.status, 200)
    assert.match(await runner.text(), /<script type="module" src="\/__drop\/runner.js">/)
    assert.equal(runner.headers.get("document-isolation-policy"), "isolate-and-require-corp")
    assert.equal(runner.headers.get("cross-origin-embedder-policy"), "require-corp")
    const script = await load(detail.serverOrigin, undefined, "/__drop/runner.js")
    assert.equal(await script.text(), "start()")
    assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8")
    assert.equal((await load(detail.contentOrigin, undefined, "/__drop/runner.js")).status, 404)
    assert.equal((await contentMiddleware(request("https://drop.example/__drop/runner.js")))?.status, 404)
    assert.equal(
      (await contentMiddleware(request(`${detail.serverOrigin}/api/todos`, { method: "POST" }))).status,
      404,
      "the app's own requests never leave the browser",
    )
  } finally {
    state.authSecret = undefined
    state.serverAppRuntimeDir = undefined
    rmSync(runtime, { recursive: true })
  }
})

test("a server app opens in its own tab on its origin, with the grant for its runner", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  try {
    insertDrop("server-tab", {
      kind: "app",
      filename: "server-tab/",
      blob_key: "apps/server-tab/u1/archive",
      server: JSON.stringify({ command: ["node", "server.mjs"] }),
    })
    const open = (mode) => {
      const event = request(`https://drop.example/api/drops/server-tab/open?mode=${mode}&path=/todos`)
      event.context.params = { id: "server-tab" }
      return openHandler(event)
    }
    const response = await open("server")
    assert.equal(response.status, 303)
    const location = new URL(response.headers.get("location"))
    assert.equal(location.origin, await contentOrigin(request("https://drop.example/"), "server-tab", "server"))
    assert.equal(location.pathname, "/todos")
    assert.ok(new URLSearchParams(location.hash.slice(1)).get("grant"))
    await assert.rejects(open("app"), { status: 404 })
  } finally {
    state.authSecret = undefined
  }
})

test("on a team Drop, an app's files stop for someone whose account is gone", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  state.mode = "team"
  try {
    state.who = state.identities.mate = { userId: "mate", role: "member", actorKind: "browser" }
    const load = await appFor("team-drop-app", { share: "team" })
    assert.equal(await load(), 200)
    delete state.identities.mate
    assert.equal(await load(10_000), 404)
  } finally {
    state.authSecret = undefined
  }
})

test("lowerCamelCase app assets revalidate when republished at the same path", async () => {
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
  const now = Date.now
  try {
    const path = "assets/logoDark.svg"
    const app = await publishApp(who, {
      files: { "index.html": "<p>App</p>", [path]: "<svg>v1</svg>" },
    })
    const detailEvent = request(`https://drop.example/api/drops/${app.id}`)
    detailEvent.context.params = { id: app.id }
    const detail = await detailHandler(detailEvent)
    const load = () =>
      contentMiddleware(
        request(`${detail.contentOrigin}/${path}`, {
          headers: { "sec-fetch-dest": "image", cookie: `drop_grant=${detail.contentGrant}` },
        }),
      )
    const before = await load()
    assert.equal(await before.text(), "<svg>v1</svg>")

    await publishApp(who, { id: app.id, files: { [path]: "<svg>v2</svg>" } })
    // Expire the isolate's file lookup while keeping the same URL and viewer grant.
    Date.now = () => now() + 10_000
    const after = await load()
    assert.equal(await after.text(), "<svg>v2</svg>")
    for (const response of [before, after]) {
      assert.equal(response.status, 200)
      assert.equal(response.headers.get("cache-control"), "private, max-age=0, must-revalidate")
    }
  } finally {
    Date.now = now
    state.authSecret = undefined
  }
})

test("only files named after their content count as hashed, so the browser never keeps one that may change", () => {
  for (const path of [
    "_nuxt/B0nDsZtt.js",
    "_nuxt/entry.2pJuYtgD.css",
    "assets/index-BdJJ9uks.js",
    "static/js/main.3f2a9c1b.js",
    "_fonts/HgJel4iAS5mDVqJaDUYKmxaMJg4zKHTGmyD1FQkOsTM-2hVuuQIZ4GSGMgNv6dvlqz7cfD6lr7xLohUph7OCgFg.woff2",
    // Rollup hashes with no digit, or with a dash or underscore in them.
    "_nuxt/CWeqyEg_.js",
    "_nuxt/BPFKiSqj.js",
    "_nuxt/lXm2UH6-.js",
    "_nuxt/zHU-kgrs.js",
    "_nuxt/-Hou_zz6.js",
    "assets/index-lXm2UH6-.js",
    "assets/logo-CWeqyEg_.svg",
    "docs/_astro/Layout.BfZOTgis.css",
    "_app/immutable/chunks/BAKrPsxf.js",
  ])
    assert.equal(isHashedAsset(path), true, path)
  for (const path of [
    "index.html",
    "logos/vans.svg",
    "_nuxt/entry.js",
    "assets/logo-2024final.png",
    "jquery-3.7.1.min.js",
    "fonts/InterVariable.woff2",
    "BkRpwUQU.js",
    "deadbeefcafe.js",
    "src/MyWidget.js",
    "_nuxt/settings.js",
    "_nuxt/Settings.js",
    "assets/Overview.md",
    "assets/MyWidget.js",
    "assets/logoDark.svg",
    "assets/siteLogo.svg",
    "assets/readFile.js",
    "assets/darkMode.js",
    "assets/logoIcon.svg",
    "assets/CSSReset.css",
    "_nuxt/TodoList.js",
    "assets/vendor-lowercase.js",
  ])
    assert.equal(isHashedAsset(path), false, path)
})

test("the frame host keeps the viewer's grant as a cookie before it writes the page, and only a well-formed one", () => {
  const script = FRAME_HOST_HTML.match(/<script\b[^>]*>([\s\S]*)<\/script>/)[1]
  const run = (grant) => {
    const cookies = []
    const written = []
    let onMessage
    const parent = { postMessage() {} }
    runInNewContext(script, {
      parent,
      window: {},
      isSecureContext: true,
      location: { protocol: "https:", pathname: "/" },
      addEventListener: (_type, handler) => (onMessage = handler),
      document: {
        body: {},
        set cookie(value) {
          cookies.push(value)
        },
        open: () => written.push(`open after ${cookies.length} cookies`),
        write() {},
        close() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      },
    })
    onMessage({ source: parent, data: { __drop: true, type: "document", html: "<p>", grant } })
    return { cookies, written }
  }
  const { cookies, written } = run("0a1b2c:3d4e5f")
  assert.deepEqual(cookies, ["drop_grant=0a1b2c:3d4e5f; Path=/; Max-Age=43200; Secure; SameSite=None; Partitioned"])
  assert.deepEqual(written, ["open after 1 cookies"])
  assert.deepEqual(run("0a:1b; Domain=vitehub.dev").cookies, [], "nothing that could add cookie attributes")
  assert.deepEqual(run(undefined).cookies, [])
})

test("the frame host reads a page on its own origin for the viewer, with the grant set first", async () => {
  const script = FRAME_HOST_HTML.match(/<script\b[^>]*>([\s\S]*)<\/script>/)[1]
  const cookies = []
  const fetched = []
  const posted = []
  let onMessage
  const parent = { postMessage: (message) => posted.push({ ...message }) }
  runInNewContext(script, {
    parent,
    window: {},
    isSecureContext: true,
    location: { pathname: "/" },
    addEventListener: (_type, handler) => (onMessage = handler),
    fetch: async (url, init) => {
      assert.equal(init.headers["x-drop-read"], "page", "a page read, whatever Sec-Fetch-Dest says")
      assert.equal(init.cache, "no-store", "never reuse the cached navigation host at the page URL")
      fetched.push({ url, cookies: cookies.length })
      return url === "/docs/getting%20started.html"
        ? { ok: true, text: async () => "<p>Start</p>" }
        : { ok: false, text: async () => "Not found" }
    },
    document: {
      body: {},
      set cookie(value) {
        cookies.push(value)
      },
    },
  })
  posted.length = 0
  onMessage({ source: parent, data: { __drop: true, type: "read", page: "docs/getting started.html", grant: "0a:1b" } })
  onMessage({ source: parent, data: { __drop: true, type: "read", page: "missing.html" } })
  onMessage({ source: {}, data: { __drop: true, type: "read", page: "index.html" } })
  for (let i = 0; i < 10; i++) await Promise.resolve()
  assert.deepEqual(fetched, [
    { url: "/docs/getting%20started.html", cookies: 1 },
    { url: "/missing.html", cookies: 1 },
  ])
  assert.deepEqual(
    posted.sort((a, b) => a.page.localeCompare(b.page)),
    [
      { __drop: true, type: "page", page: "docs/getting started.html", html: "<p>Start</p>" },
      { __drop: true, type: "page", page: "missing.html", html: undefined },
    ],
  )
})

test("the frame host asks for its page on load, and again when the viewer says hello after missing that", () => {
  const script = FRAME_HOST_HTML.match(/<script\b[^>]*>([\s\S]*)<\/script>/)[1]
  const asked = []
  let onMessage
  // Copied out of the sandbox, whose objects have its own prototypes.
  const parent = { postMessage: (message) => asked.push({ ...message }) }
  runInNewContext(script, {
    parent,
    window: {},
    location: { pathname: "/docs/", search: "?tab=vue", hash: "#install" },
    addEventListener: (_type, handler) => (onMessage = handler),
    document: { body: {} },
  })
  onMessage({ source: parent, data: { __drop: true, type: "hello" } })
  onMessage({ source: {}, data: { __drop: true, type: "hello" } })
  // The whole address, query and hash included, so a deep link's page opens as it was linked.
  assert.deepEqual(asked, [
    { __drop: true, type: "host", path: "/docs/?tab=vue#install" },
    { __drop: true, type: "host", path: "/docs/?tab=vue#install" },
  ])
})

test("the frame host keeps a written page hidden until its stylesheets load, fail, or take 3 seconds", () => {
  const script = FRAME_HOST_HTML.match(/<script\b[^>]*>([\s\S]*)<\/script>/)[1]
  const run = (html, links = [], initialStyle = {}) => {
    let written = ""
    let held = false
    let onMessage
    const timers = []
    const parent = { postMessage() {} }
    const rootStyle = {
      ...initialStyle,
      getPropertyValue: (name) => (name === "visibility" ? (rootStyle.value ?? "") : ""),
      getPropertyPriority: (name) => (name === "visibility" ? (rootStyle.priority ?? "") : ""),
      setProperty: (...args) => {
        rootStyle.calls ??= []
        rootStyle.calls.push(args)
        rootStyle.set = args
        rootStyle.value = args[1]
        rootStyle.priority = args[2]
      },
      removeProperty: (name) => {
        rootStyle.removed = name
        rootStyle.value = ""
        rootStyle.priority = ""
      },
    }
    runInNewContext(script, {
      parent,
      window: {},
      isSecureContext: true,
      location: { protocol: "https:", pathname: "/" },
      addEventListener: (_type, handler) => (onMessage = handler),
      matchMedia: (media) => ({ matches: media !== "print" }),
      setTimeout: (callback, ms) => timers.push({ callback, ms }),
      document: {
        body: {},
        documentElement: { style: rootStyle },
        open() {},
        write: (value) => ((written += value), (held = value.includes("data-drop-hold"))),
        close() {},
        querySelector: () => (held ? { remove: () => (held = false) } : null),
        querySelectorAll: () => links,
      },
    })
    onMessage({ source: parent, data: { __drop: true, type: "document", html } })
    return { written: () => written, held: () => held, rootStyle, timers }
  }
  const link = (props = {}) => {
    const listeners = {}
    return {
      sheet: null,
      disabled: false,
      media: "",
      ...props,
      addEventListener: (type, handler) => (listeners[type] = handler),
      fire: (type) => listeners[type]?.(),
    }
  }

  const hold = "<style data-drop-hold>html{visibility:hidden!important}</style>"
  assert.equal(
    run('<!doctype html><html><head lang="x"><title>A</title></head><header></header>').written(),
    `<!doctype html><html><head lang="x">${hold}<title>A</title></head><header></header>`,
  )
  assert.equal(run("<!DOCTYPE html><header>A</header>").written(), `<!DOCTYPE html>${hold}<header>A</header>`)
  assert.equal(run("<p>A</p>").written(), `${hold}<p>A</p>`)
  const immediate = run("<p>A</p>")
  assert.equal(immediate.held(), false, "nothing to wait for")
  assert.deepEqual(immediate.rootStyle.set, ["visibility", "hidden", "important"])
  assert.equal(immediate.rootStyle.removed, "visibility")

  const existing = run('<html style="visibility: visible !important"><head></head>', [], {
    value: "visible",
    priority: "important",
  })
  assert.deepEqual(existing.rootStyle.calls, [
    ["visibility", "hidden", "important"],
    ["visibility", "visible", "important"],
  ])

  const css = link()
  const broken = link()
  const page = run("<head></head>", [
    css,
    broken,
    link({ media: "print" }),
    link({ disabled: true }),
    link({ sheet: {} }),
  ])
  assert.equal(page.held(), true)
  css.fire("load")
  assert.equal(page.held(), true, "one stylesheet still loading")
  broken.fire("error")
  assert.equal(page.held(), false)
  assert.equal(page.rootStyle.removed, "visibility")

  const slow = run("<head></head>", [link()])
  assert.equal(slow.timers[0].ms, 3000)
  slow.timers[0].callback()
  assert.equal(slow.held(), false)
})

test("an app on a shared content origin or none gets no grant, and its text files for the viewer to inline", async () => {
  insertDrop("app", { kind: "app", filename: "app/", blob_key: null })
  for (const [path, body] of [
    ["index.html", "<p>Hi</p>"],
    ["logo.png", "PNG"],
  ]) {
    objects.set(`apps/app/p/${path}`, { body: new Blob([body]), uploadedAt: new Date() })
    sql
      .prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, 3)")
      .run("app", path, `apps/app/p/${path}`)
  }
  const event = request("https://drop.example/api/drops/app")
  event.context.params = { id: "app" }
  const detail = await detailHandler(event)
  assert.equal(detail.contentGrant, undefined)
  assert.deepEqual(Object.keys(detail.files), ["index.html"], "binary files aren't read as text")
  assert.deepEqual(detail.paths, ["index.html", "logo.png"])
})

test("app pages map to the URLs a static host serves them at", () => {
  const pages = ["index.html", "about.html", "product/index.html", "docs/a b/index.html"]
  for (const [path, page] of [
    ["/", "index.html"],
    ["", "index.html"],
    ["/product/", "product/index.html"],
    ["/product", "product/index.html"],
    ["/about", "about.html"],
    ["/about.html", "about.html"],
    ["/docs/a b/", "docs/a b/index.html"],
    ["/missing", null],
  ])
    assert.equal(pageAt(pages, path), page, path)
  assert.equal(pageUrl("index.html"), "/")
  assert.equal(pageUrl("product/index.html"), "/product/")
  // Clean URLs, as Cloudflare Pages, Netlify and Vercel serve them and a built site's router expects.
  assert.equal(pageUrl("about.html"), "/about")
  assert.equal(pageUrl("integrations/components.html"), "/integrations/components")
  assert.equal(pageUrl("docs/a b/index.html"), "/docs/a%20b/")
  for (const page of pages) assert.equal(pageAt(pages, decodeURI(pageUrl(page))), page)
})

test("an app address answers with its page, or the 404.html, 200.html or index.html a static host falls back to", () => {
  const pages = ["index.html", "200.html", "404.html", "integrations/components.html", "docs/a b/index.html"]
  assert.equal(appPageFor(pages, "/integrations/components?tab=vue#props"), "integrations/components.html")
  assert.equal(appPageFor(pages, "/docs/a%20b/#top"), "docs/a b/index.html")
  // A path without its slash or .html, as a deep link is typed, opens foo.html or foo/index.html.
  assert.equal(appPageFor(pages, "/docs/a%20b"), "docs/a b/index.html")
  assert.equal(appPageFor(pages, "/integrations/components/"), "404.html")
  assert.equal(appPageFor(pages, "/missing"), "404.html")
  assert.equal(appPageFor(["index.html", "200.html"], "/missing"), "200.html")
  assert.equal(appPageFor(["index.html"], "/missing"), "index.html")
})

test("a drop link's ?path= is an address on the app's own origin, and nothing that leaves it", () => {
  assert.equal(appLocation("/integrations/components"), "/integrations/components")
  assert.equal(appLocation("integrations/components"), "/integrations/components")
  assert.equal(appLocation("/search?q=a b#results"), "/search?q=a%20b#results")
  // A hand-written link's hash comes after its query, outside ?path=.
  assert.equal(appLocation("/guide", "#install"), "/guide#install")
  assert.equal(appLocation("/guide#setup", "#install"), "/guide#setup")
  assert.equal(appLocation("/guide", "#"), "/guide")
  // The viewer puts it after the app's origin: it may never name another host there.
  const origin = "https://abc-drop.vitehub.dev"
  for (const away of [
    "//evil.example/x",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example/",
    "@evil.example",
    "/%2F%2Fevil.example",
  ]) {
    const at = appLocation(away)
    if (at !== null) assert.equal(new URL(origin + at).origin, origin, away)
  }
  assert.equal(appLocation("//evil.example/x"), null)
  assert.equal(appLocation(undefined), null)
  assert.equal(appLocation(""), null)
})

test("Drop's scripts go first in the head without dropping the page out of standards mode", () => {
  assert.equal(
    prependToHead("<!doctype html><html><head><title>x</title></head></html>", "<x>"),
    "<!doctype html><html><head><x><title>x</title></head></html>",
  )
  assert.equal(prependToHead("<!DOCTYPE html><p>hi", "<x>"), "<!DOCTYPE html><x><p>hi")
  assert.equal(prependToHead("<p>hi", "<x>"), "<x><p>hi")
  const app = injectRuntime(
    buildProjectDocument(
      {
        "index.html": '<!doctype html><html><head></head><body><a href="/about/">About</a></body></html>',
        "about/index.html": "",
      },
      "index.html",
    ),
    false,
  )
  assert.ok(app.startsWith("<!doctype html>"))
  const shim = app.indexOf(OPAQUE_ORIGIN_SHIM)
  assert.notEqual(shim, -1, "the page carries the opaque shim")
  assert.ok(shim < app.indexOf("const pageAt"), "the opaque shim runs before the app runtime")
})

/** Runs the shim in a window whose storage, cookies, and URL changes throw, like an opaque-origin sandbox. */
function opaqueWindow(origin = "null") {
  const insecure = () => {
    throw new Error("The operation is insecure.")
  }
  const calls = []
  const history = {
    pushState(state, title, url) {
      if (url !== undefined) insecure()
      calls.push(["push", state])
    },
    replaceState(state, title, url) {
      if (url !== undefined) insecure()
      calls.push(["replace", state])
    },
  }
  const document = {}
  Object.defineProperty(document, "cookie", { configurable: true, get: insecure, set: insecure })
  const window = { history, document, self: { origin }, calls }
  window.window = window
  for (const name of ["localStorage", "sessionStorage"])
    Object.defineProperty(window, name, { configurable: true, get: insecure })
  runInNewContext(OPAQUE_ORIGIN_SHIM, window)
  return window
}

test("in an opaque sandbox, storage and cookies last for the page and URL changes keep their state", () => {
  const window = opaqueWindow()
  window.localStorage.setItem("palette", "slate")
  assert.equal(window.localStorage.getItem("palette"), "slate")
  assert.equal(window.localStorage.length, 1)
  assert.equal(window.localStorage.key(0), "palette")
  window.localStorage.removeItem("palette")
  assert.equal(window.localStorage.getItem("palette"), null)
  window.sessionStorage.setItem("n", 1)
  assert.equal(window.sessionStorage.getItem("n"), "1")
  window.document.cookie = "a=1; path=/"
  window.document.cookie = "b=2"
  assert.equal(window.document.cookie, "a=1; b=2")
  window.document.cookie = "a=; max-age=0"
  assert.equal(window.document.cookie, "b=2")
  window.history.pushState({ page: 2 }, "", "/product/")
  window.history.replaceState({ page: 3 }, "", "#top")
  assert.deepEqual(window.calls, [
    ["push", { page: 2 }],
    ["replace", { page: 3 }],
  ])
})

test("on a real origin the shim leaves the browser's own storage alone", () => {
  assert.throws(() => opaqueWindow("https://drop-usercontent.example").localStorage)
})

test("a page someone else built gets only the comment layer: no theme of Drop's, no image zoom", () => {
  const tailwind =
    '<!doctype html><html><head><style>.a{color:var(--color-black)}</style></head><body><img src="x.png"></body></html>'
  const own = injectRuntime(tailwind, true, 0, true)
  assert.doesNotMatch(own, /data-drop-theme/)
  assert.doesNotMatch(own, /classList\.toggle\("dark"/)
  assert.match(own, /const AUTHORED = true, THEMED = false, DARK = true;/)
  assert.doesNotMatch(own, /__AUTHORED__/)
  // A plan written to the authoring guide still gets Drop's theme and follows dark mode.
  const plan = injectRuntime('<html><head></head><body style="color:var(--foreground)"></body></html>', true, 0, true)
  assert.match(plan, /data-drop-theme/)
  assert.match(plan, /classList\.toggle\("dark", true\)/)
  // Drop's own documents keep the zoom.
  assert.match(
    injectRuntime("<html><head></head><body></body></html>", false),
    /const AUTHORED = false, THEMED = true, DARK = false;/,
  )
})

test("every script the runtime injects parses, tools included", () => {
  const html = injectRuntime("<!doctype html><html><head></head><body><p>Hi</p></body></html>", false, 0, true)
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1])
  assert.ok(scripts.length >= 3)
  for (const source of scripts) assert.doesNotThrow(() => new Script(source))
})

test("a comment may point at a spot on an element, but an area needs both sides", async () => {
  const v = await import("valibot")
  const { CommentSchema } = await import("../../shared/schemas.ts")
  const spot = { kind: "area", selector: "main > p", ox: 400, oy: 500, body: "This" }
  assert.equal(v.safeParse(CommentSchema, spot).success, true)
  assert.equal(v.safeParse(CommentSchema, { ...spot, ow: 100, oh: 50 }).success, true)
  assert.equal(v.safeParse(CommentSchema, { ...spot, ow: 100 }).success, false)
})
