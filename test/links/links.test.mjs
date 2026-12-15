import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { sql, state, migrate, reset, who, event, insertDrop } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { default: linkHandler } = await import("../../server/api/links/[id].get.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { dropPath, linkedDropPath, newLink, slugify } = await import("../../shared/links.ts")
const { reportTarget } = await import("../../shared/trust.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, readDrop, updateDrop],
})
async function call(tool, input) {
  const request = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: tool.name, arguments: input },
      }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await server(request), request)).text()
  const body = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  if (body.error) return { isError: true, message: body.error.message }
  return body.result.isError
    ? { isError: true, message: body.result.content.map((block) => block.text).join(" ") }
    : body.result.structuredContent
}

/** GET a route whose `[id]` param is `id`, as the page does. */
async function get(handler, id, query = "") {
  const request = event(`/api/x/${id}${query}`)
  request.context.params = { id }
  try {
    return await handler(request)
  } catch (error) {
    return { status: error.status }
  }
}

test("opening a saved Drop link adds the review folder without discarding its destination", () => {
  const origin = "https://drop.example"
  assert.equal(linkedDropPath(`${origin}/d/doc/saved-slug?v=1`, origin, "review"), "/d/doc/saved-slug?v=1&in=review")
  const saved = new URL(linkedDropPath(`${origin}/drops/app?path=/guide&in=old#install`, origin, "review"), origin)
  assert.equal(saved.pathname, "/drops/app")
  assert.equal(saved.searchParams.get("path"), "/guide")
  assert.deepEqual(saved.searchParams.getAll("in"), ["review"])
  assert.equal(saved.hash, "#install")
  assert.equal(linkedDropPath("https://other.example/d/doc?v=1", origin, "review"), undefined)
})

test("read_drop does not annotate quarantined or banned publishers' folder items", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, visibility: "public", team_folder: 1 })
  insertDrop("target", { visibility: "public" })
  sql.exec("INSERT INTO user (id, name, email, banned) VALUES ('banned', 'Banned', 'banned@example.com', 1)")
  insertDrop("hidden-doc", { parent_id: "folder", quarantined_at: Date.now() })
  insertDrop("banned-doc", { parent_id: "folder", owner_id: "banned" })
  for (const [id, moderation] of [
    ["hidden-link", { quarantined_at: Date.now() }],
    ["banned-link", { owner_id: "banned" }],
    ["visible-link", {}],
  ])
    insertDrop(id, {
      parent_id: "folder",
      kind: "link",
      blob_key: null,
      site_url: "https://drop.example/d/target",
      ...moderation,
    })
  for (const id of ["hidden-doc", "banned-doc", "target"])
    sql
      .prepare("INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES (?, ?, 1, ?)")
      .run(id, who.userId, 42)
  const read = await call(readDrop, { id: "folder" })
  const child = (id) => read.children.find((item) => item.id === id)
  for (const id of ["hidden-doc", "banned-doc", "hidden-link", "banned-link"]) {
    assert.equal(child(id).approval, undefined)
    assert.equal(child(id).linkedDrop, undefined)
  }
  assert.equal(child("visible-link").linkedDrop.id, "target")
  assert.equal(child("visible-link").approval.version, 1)
})

test("slugs read well, stay short, and keep only letters and numbers", () => {
  assert.equal(slugify("Hipoteca de 75.000 € a 10 años (octubre 2026)"), "hipoteca-de-75-000-a-10-anos-octubre-2026")
  assert.equal(slugify("  --Ünïcode__Café!! "), "unicode-cafe")
  assert.equal(slugify("日本語"), "")
  const long = slugify("one two three four five six seven eight nine ten eleven twelve thirteen")
  assert.ok(long.length <= 60 && !long.endsWith("-") && long.startsWith("one-two"), long)
  assert.match(newLink(), /^[0-9a-hjkmnp-tv-z]{12}$/)
  assert.notEqual(newLink(), newLink())
  assert.equal(dropPath({ link: "abc", slug: "plan" }), "/d/abc/plan")
  assert.equal(dropPath({ link: "abc", slug: "plan" }, 2), "/d/abc/plan?v=2")
  assert.equal(dropPath({ link: "abc", slug: "" }), "/d/abc")
})

test("each new version tells the readers of its link, docs and apps alike, and a first publish has none to tell", async () => {
  const v1 = await call(publish, { markdown: "# Plan", note: "First", lifetime: "review" })
  assert.deepEqual(state.refreshedLinks, [])
  await call(publish, { previous: v1.url, markdown: "# Plan, v2", note: "Second" })
  assert.deepEqual(state.refreshedLinks, [v1.url.split("/")[4]])

  state.refreshedLinks.length = 0
  const app = await call(publish, {
    files: { "index.html": "<h1>One</h1>" },
    name: "Demo",
    note: "First",
    lifetime: "review",
  })
  assert.deepEqual(state.refreshedLinks, [])
  await call(publish, { previous: app.url, files: { "index.html": "<h1>Two</h1>" }, note: "Second" })
  assert.deepEqual(state.refreshedLinks, [app.url.split("/")[4]])
})

test("a doc keeps one link across versions; it opens the latest, and ?v= pins one", async () => {
  const v1 = await call(publish, {
    markdown: "# Hipoteca de 75.000 €",
    note: "First",
    lifetime: "review",
    share: "public_comment",
    slug: "Hipoteca Madrid",
  })
  assert.match(v1.url, /^https:\/\/drop\.example\/d\/[0-9a-z]{12}\/hipoteca-madrid$/)
  const v2 = await call(publish, { previous: v1.url, markdown: "# Hipoteca, v2", note: "Second" })
  assert.equal(v2.version, 2)
  assert.equal(v2.url, v1.url, "the link stays the same")
  const link = v1.url.split("/")[4]
  assert.equal(v1.id, link, "a drop's id is its link's key")
  assert.equal(v2.id, link)
  assert.deepEqual(
    { ...sql.prepare("SELECT slug, filename, version FROM drops WHERE id = ?").get(link) },
    { slug: "hipoteca-madrid", filename: "hipoteca-madrid.md", version: 2 },
  )
  assert.deepEqual(
    { ...sql.prepare("SELECT filename, note FROM drop_versions WHERE drop_id = ? AND version = 1").get(link) },
    { filename: "hipoteca-madrid.md", note: "First" },
  )

  state.who = null
  assert.deepEqual(await get(linkHandler, link), { id: link, link, slug: "hipoteca-madrid", version: 2, latest: 2 })
  assert.deepEqual(await get(linkHandler, link, "?v=1"), {
    id: link,
    link,
    slug: "hipoteca-madrid",
    version: 1,
    latest: 2,
  })
  assert.equal((await get(linkHandler, link, "?v=7")).status, 404)
  assert.equal((await get(linkHandler, "nolinklikethis")).status, 404)
  assert.equal((await get(detailHandler, link)).version, 2, "the drop API opens the latest")
  assert.equal((await get(detailHandler, link, "?v=1")).note, "First", "and ?v= an earlier one")
})

test("a private doc's link answers like a missing one", async () => {
  const doc = await call(publish, {
    markdown: "# Private",
    note: "x",
    lifetime: "review",
    slug: "secret",
    share: "private",
  })
  const link = doc.url.split("/")[4]
  state.who = null
  assert.equal((await get(linkHandler, link)).status, 404)
  assert.equal((await get(linkHandler, doc.id)).status, 404)
  state.who = { ...who }
  assert.equal((await get(linkHandler, link)).id, doc.id, "its owner opens it")
})

test("an agent names drops by id, link, or URL, and renames the link for every version", async () => {
  const v1 = await call(publish, { markdown: "# Plan", note: "x", lifetime: "review", slug: "plan" })
  const v2 = await call(publish, { previous: v1.id, markdown: "# Plan 2", note: "y" })
  const link = v1.url.split("/")[4]
  assert.equal((await call(readDrop, { id: link })).version, 2)
  assert.equal((await call(readDrop, { id: `${v1.url}?v=1` })).version, 1)
  assert.match((await call(updateDrop, { id: v2.id, slug: "!!" })).message, /letters or numbers/)
  assert.match((await call(updateDrop, { id: v2.id, slug: "Launch Plan" })).url, /\/launch-plan$/)
  assert.equal(sql.prepare("SELECT slug FROM drops WHERE id = ?").get(link).slug, "launch-plan")
  const v3 = await call(publish, { previous: link, markdown: "# Plan 3", note: "z", slug: "final-plan" })
  assert.equal(v3.version, 3)
  assert.equal(sql.prepare("SELECT slug FROM drops WHERE id = ?").get(link).slug, "final-plan")
})

test("without a slug the title names the link; a drop's id opens it", async () => {
  const doc = await call(publish, { markdown: "# Año nuevo", note: "x", lifetime: "review" })
  assert.match(doc.url, /\/ano-nuevo$/)
  insertDrop("old-drop", { title: "Old Plan" })
  state.who = null
  assert.deepEqual(await get(linkHandler, "old-drop"), {
    id: "old-drop",
    link: "old-drop",
    slug: "old-plan",
    version: 1,
    latest: 1,
  })
})

test("every version of an HTML doc runs on the same content origin", async () => {
  state.contentOrigin = "https://*-drop.example.com"
  const v1 = await call(publish, {
    html: "<title>Page</title><p>1</p>",
    note: "x",
    lifetime: "review",
    share: "public",
  })
  const v2 = await call(publish, { previous: v1.id, html: "<title>Page</title><p>2</p>", note: "y" })
  state.who = null
  const first = (await get(detailHandler, v1.id)).contentOrigin
  assert.match(first, /^https:\/\/[a-z2-7]{26}-drop\.example\.com$/)
  assert.equal((await get(detailHandler, v2.id)).contentOrigin, first)
})

test("a slugged link can be reported", () => {
  assert.equal(reportTarget("/d/abc123/some-plan"), "/d/abc123")
  assert.equal(reportTarget("/d/abc123"), "/d/abc123")
  assert.equal(reportTarget("/d/abc/x/y"), null)
})
