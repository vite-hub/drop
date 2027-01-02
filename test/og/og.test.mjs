import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { calls, event, insertDrop, migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"
const { default: ogHandler } = await import("../../server/routes/og/[id].get.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { docLead, dropExcerpt, ogCardHtml } = await import("../../server/utils/og.ts")
const { findDrop } = await import("../../server/utils/drops.ts")

migrate()
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM drop_texts")
})

async function card(id) {
  const request = event(`/og/${id}`)
  request.context.params = { id }
  return ogHandler(request)
}

const text = (id, value) => sql.prepare("INSERT INTO drop_texts (drop_id, text) VALUES (?, ?)").run(id, value)

test("a public drop's card shows its title and first words, and renders once", async () => {
  insertDrop("loan", { visibility: "public", title: "Hipoteca de 80.000 €" })
  objects.set("loan.md", {
    body: new Blob(["# Hipoteca de 80.000 €\n\nING y CaixaBank, para devolverla en 2,5 a 3 años."]),
    uploadedAt: new Date(),
  })

  const first = await card("loan.png")
  assert.equal(first.headers.get("content-type"), "image/png")
  assert.equal(first.headers.get("cache-control"), "public, max-age=3600")
  assert.equal(await first.text(), "card")
  assert.equal(state.ogRenders.length, 1)
  assert.match(state.ogRenders[0].html, /<h1>Hipoteca de 80\.000 €<\/h1>/)
  assert.match(state.ogRenders[0].html, /<p>ING y CaixaBank, para devolverla en 2,5 a 3 años\.<\/p>/)
  assert.match(state.ogRenders[0].html, /src="https:\/\/drop\.example\/favicon\.svg"/)
  assert.equal(calls.writes.at(-1).options.ttl, 60 * 60 * 24 * 30)

  const again = await card("loan.png")
  assert.equal(again.headers.get("content-type"), "image/png")
  assert.equal(state.ogRenders.length, 1, "the cached card answers")
  assert.equal(calls.get, 1, "only the first request reads the document")

  sql.prepare("UPDATE drops SET title = 'Hipoteca, revisada' WHERE id = 'loan'").run()
  await card("loan.png")
  assert.equal(state.ogRenders.length, 2, "a renamed drop gets a new card")

  objects.set("edited.md", { body: new Blob(["# New heading"]), uploadedAt: new Date() })
  sql.prepare("UPDATE drops SET blob_key = 'edited.md' WHERE id = 'loan'").run()
  await card("loan.png")
  assert.match(state.ogRenders[2].html, /<h1>New heading<\/h1>/)
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'loan'").run()
  assert.equal((await card("loan.png")).headers.get("location"), "/og.png")
})

test("a page's card leads with its first heading, not the title it was published as", async () => {
  insertDrop("wireframe", {
    visibility: "public",
    kind: "html",
    title: "content/landing/pages/homepage/wireframe.html",
    filename: "wireframe.html",
    blob_key: "wireframe.html",
  })
  objects.set("wireframe.html", {
    body: new Blob([
      "<title>Homepage</title><nav>01 · Nav Handfast Studio</nav><h1>Software made <em>just</em> for you</h1><p>We build it in days &amp; not months.</p>",
    ]),
    uploadedAt: new Date(),
  })
  await card("wireframe.png")
  const { html } = state.ogRenders[0]
  assert.match(html, /<main><h1>Software made just for you<\/h1>/)
  assert.match(html, /<p>We build it in days &amp; not months\.<\/p>/)
  assert.doesNotMatch(html, /wireframe\.html/)
  objects.delete("wireframe.html")
  assert.equal(await (await card("wireframe.png")).text(), "card")
  assert.equal(calls.get, 1)
  assert.equal(state.ogRenders.length, 1)
})

test("the HTML lead ignores inert headings and keeps later headings in the excerpt", () => {
  assert.deepEqual(
    docLead(
      "html",
      '<!-- <h1>Old layout</h1> --><template><template></template><h1>Draft</h1></template><textarea><h1>Example</h1></textarea><h1 data-label=">">Current &copy; layout</h1><h1>Release notes</h1><p>Ship Friday.</p>',
    ),
    { headline: "Current © layout", excerpt: "Release notes Ship Friday." },
  )
  assert.deepEqual(docLead("html", "<nav>Home About</nav><h1>Welcome</h1>"), {
    headline: "Welcome",
    excerpt: undefined,
  })
  assert.deepEqual(docLead("html", "<h2>Overview</h2><p>All the words.</p>"), {
    headline: undefined,
    excerpt: "Overview All the words.",
  })
})

test("the Markdown lead accepts a leading ATX H1 at EOF, not code or a later heading", () => {
  assert.deepEqual(docLead("markdown", "# Roadmap"), { headline: "Roadmap", excerpt: undefined })
  assert.deepEqual(
    docLead("markdown", "---\r\ntitle: Page\r\n---\r\n   \r\n  # **Overview** ##\r\n# Release notes\r\nShip Friday."),
    { headline: "Overview", excerpt: "Release notes Ship Friday." },
  )
  assert.equal(docLead("markdown", "    # example shell comment\n").headline, undefined)
  assert.equal(docLead("markdown", "\t# example shell comment\n").headline, undefined)
  assert.equal(docLead("markdown", "```sh\n# example shell comment\n```\n# Later").headline, undefined)
  assert.equal(docLead("markdown", "Intro text\n# Later").headline, undefined)
})

test("a failed source read falls back to the published title and indexed excerpt", async () => {
  insertDrop("unavailable", { visibility: "public", title: "Published title" })
  objects.delete("unavailable.md")
  text("unavailable", "Indexed excerpt.")
  const response = await card("unavailable.png")
  assert.equal(response.headers.get("content-type"), "image/png")
  assert.match(state.ogRenders[0].html, /<main><h1>Published title<\/h1><p>Indexed excerpt\.<\/p>/)
  objects.set("unavailable.md", { body: new Blob(["# Recovered"]), uploadedAt: new Date() })
  await card("unavailable.png")
  assert.match(state.ogRenders[1].html, /<h1>Recovered<\/h1>/)
})

test("anything a stranger can't open gets the generic card, the same as a missing drop", async () => {
  insertDrop("mine", { visibility: "private", title: "Salary plan" })
  insertDrop("team", { visibility: "team", title: "Team plan" })
  state.who = who
  for (const id of ["mine.png", "team.png", "gone.png", "mine", "../mine.png"]) {
    const response = await card(id)
    assert.equal(response.status, 302, id)
    assert.equal(response.headers.get("location"), "/og.png", id)
  }
  assert.equal(state.ogRenders.length, 0)
})

test("a host without Browser Run, or a caller past the render limit, gets the generic card", async () => {
  insertDrop("open", { visibility: "public" })
  state.ogBrowser = false
  assert.equal((await card("open.png")).headers.get("location"), "/og.png")
  assert.equal(calls.get, 0)
  assert.equal(state.ogRenders.length, 0)
  assert.equal(calls.writes.length, 0)

  state.ogBrowser = true
  state.failBurst = true
  assert.equal((await card("open.png")).headers.get("location"), "/og.png")
  assert.equal(state.bursts.at(-1).bucket, "og-image")
})

test("on a VPS, each signed-out caller gets its own render limit, by the address the proxy adds", async () => {
  const { H3Event } = await import("h3")
  insertDrop("open", { visibility: "public" })
  state.ogBrowser = false
  for (const forwarded of ["198.51.100.7", "203.0.113.1, 198.51.100.7"]) {
    const request = new H3Event(
      new Request("https://drop.example/og/open.png", {
        headers: { "x-forwarded-for": forwarded, "cf-connecting-ip": "203.0.113.2" },
      }),
    )
    request.context.log = { set() {}, error() {}, warn() {} }
    request.context.params = { id: "open.png" }
    await ogHandler(request)
  }
  assert.deepEqual(
    state.bursts.map((burst) => burst.key),
    ["198.51.100.7", "198.51.100.7"],
  )
})

test("the card escapes what the drop's owner wrote and loads local Geist fonts", () => {
  const html = ogCardHtml(
    { title: `<img src=x onerror="x">`, excerpt: "a & b", kind: "markdown", version: 2, date: 0 },
    "https://drop.example",
  )
  assert.doesNotMatch(html, /<img src=x/)
  assert.match(html, /&lt;img src=x onerror=&quot;x&quot;&gt;/)
  assert.match(html, /<p>a &amp; b<\/p>/)
  assert.match(html, /<span>Doc<\/span><span>v2<\/span>/)
  assert.doesNotMatch(html, /fonts\.googleapis\.com/)
  assert.match(html, /https:\/\/drop\.example\/vendor\/fonts\/geist\/geist-latin-wght-normal\.woff2/)
})

test("a word that ends exactly at the excerpt limit stays visible", () => {
  const full = "word ".repeat(39) + "final"
  assert.equal(docLead("markdown", `${full} next`).excerpt, `${full}…`)
  assert.equal(docLead("markdown", `${full}ly next`).excerpt, `${"word ".repeat(39).trim()}…`)
})

test("a long unbroken excerpt never ends in half an emoji", () => {
  const prefix = "文".repeat(198)
  assert.equal(docLead("html", `<p>${prefix}🌍文</p>`).excerpt, `${prefix}🌍…`)
  assert.equal(docLead("html", `<p>${prefix}文🌍</p>`).excerpt, `${prefix}文…`)
})

test("excerpts end on a whole word and come from what each kind says", async () => {
  insertDrop("long", { visibility: "public" })
  const words = Array.from({ length: 80 }, (_, index) => `word${index}`).join(" ")
  text("long", words)
  const long = await dropExcerpt(await findDrop("long"))
  assert.ok(long.length <= 201)
  assert.match(long, /word\d+…$/)

  insertDrop("callout", { visibility: "public" })
  text("callout", "[!IMPORTANT] Decisión: ING Variable , firmada a 10 años.")
  assert.equal(await dropExcerpt(await findDrop("callout")), "Decisión: ING Variable, firmada a 10 años.")

  insertDrop("folder", { kind: "folder", blob_key: null, note: "Plans the agents file here." })
  assert.equal(await dropExcerpt(await findDrop("folder")), "Plans the agents file here.")

  insertDrop("image", { kind: "image", filename: "a.png", blob_key: "a.png" })
  assert.equal(await dropExcerpt(await findDrop("image")), undefined)
})

test("the drop page's detail carries the excerpt from the doc's own text", async () => {
  insertDrop("doc", { visibility: "public" })
  objects.set("doc.md", { body: new Blob(["# Title\n\nThe **first** words of the doc."]), uploadedAt: new Date() })
  const request = event("/api/drops/doc")
  request.context.params = { id: "doc" }
  const detail = await detailHandler(request)
  assert.equal(detail.excerpt, "The first words of the doc.")
})

test("only large public pages reuse their description, and only for the same source", async () => {
  const { Parser } = await import("parse5")
  const parse = vi.spyOn(Parser, "parse")
  insertDrop("page", { kind: "html", filename: "page.html", blob_key: "page.html" })
  const put = (word) => {
    const source = `<nav>Skip</nav><h1>Title</h1><p>${word} &amp; more.</p><script>${"x".repeat(150000)}</script>`
    objects.set("page.html", { body: new Blob([source]), uploadedAt: new Date() })
    return source
  }
  const open = async (query = "") => {
    const request = event(`/api/drops/page${query}`)
    request.context.params = { id: "page" }
    return detailHandler(request)
  }
  const source = put("First")
  assert.equal((await open("?omit=content")).excerpt, "First & more.")
  assert.equal((await open("?prefetch=1")).excerpt, "First & more.")
  assert.equal((await open()).content, source)
  assert.equal(parse.mock.calls.length, 1)
  const other = put("Other")
  assert.equal((await open()).excerpt, "Other & more.")
  assert.equal(parse.mock.calls.length, 2)
  sql.exec("UPDATE drops SET last_accessed_at = 1 WHERE id = 'page'")
  await assert.rejects(open(), { status: 410 })
  sql.prepare("UPDATE drops SET share = 'private', last_accessed_at = ? WHERE id = 'page'").run(Date.now())
  await assert.rejects(open(), { status: 404 })
  state.who = who
  assert.equal((await open()).excerpt, "Other & more.")
  assert.equal((await open()).excerpt, "Other & more.")
  assert.equal(parse.mock.calls.length, 4)
  parse.mockClear()
  for (const query of ["?omit=content", "?prefetch=1"]) {
    const detail = await open(query)
    assert.equal(detail.content, other)
    assert.equal(detail.excerpt, undefined)
  }
  assert.equal(parse.mock.calls.length, 0)
  parse.mockRestore()
})

test("simultaneous cold cards share one render after each caller passes the limit", async () => {
  insertDrop("burst", { visibility: "public" })
  const ready = Promise.withResolvers()
  let reads = 0
  vi.spyOn(state.storage, "getItemRaw").mockImplementation(async () => {
    if (++reads === 10) ready.resolve()
    await ready.promise
    return null
  })
  const responses = await Promise.all(Array.from({ length: 10 }, () => card("burst.png")))
  assert.equal(state.bursts.length, 10)
  assert.equal(calls.get, 1)
  assert.equal(state.ogRenders.length, 1)
  assert.equal(calls.writes.length, 1)
  for (const response of responses) assert.equal(await response.text(), "card")
})

test("a pending render cannot bypass revocation or a caller's limit", async () => {
  insertDrop("pending", { visibility: "public" })
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const body = objects.get("pending.md").body
  vi.spyOn(body, "text").mockImplementationOnce(async () => {
    started.resolve()
    return resume.promise
  })
  const first = card("pending.png")
  await started.promise
  state.failBurst = true
  assert.equal((await card("pending.png")).status, 302)
  state.failBurst = false
  sql.exec("UPDATE drops SET share = 'private' WHERE id = 'pending'")
  assert.equal((await card("pending.png")).status, 302)
  resume.resolve("# Source")
  assert.equal(await (await first).text(), "card")
  assert.equal((await card("pending.png")).status, 302)
})

test("a cached card uses assets from its own origin", async () => {
  const { H3Event } = await import("h3")
  insertDrop("origins", { visibility: "public" })
  await card("origins.png")
  const request = new H3Event(new Request("https://other.example/og/origins.png"))
  request.context.params = { id: "origins.png" }
  await ogHandler(request)
  assert.equal(state.ogRenders.length, 2)
  assert.match(state.ogRenders[1].html, /src="https:\/\/other\.example\/favicon\.svg"/)
})

test("a failed browser render leaves the next request free to retry", async () => {
  insertDrop("retry", { visibility: "public" })
  vi.spyOn(objects.get("retry.md").body, "text").mockImplementationOnce(async () => {
    state.ogBrowser = false
    return "# Source"
  })
  assert.equal((await card("retry.png")).status, 302)
  assert.equal(calls.writes.length, 0)
  state.ogBrowser = true
  assert.equal(await (await card("retry.png")).text(), "card")
  assert.equal(state.ogRenders.length, 2)
})
