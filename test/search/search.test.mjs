import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { mcpClient } from "../mcp/client.mjs"
import { sql, state, migrate, reset, insertDrop, who, objects, queries } from "../cost/harness.mjs"
const { findDrop, listDrops, recordSharedVisit, searchEverything } = await import("../../server/utils/drops.ts")
const boards = await import("../../shared/board.ts")
const { writeBoard } = await import("../../server/utils/boards.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { indexMissingTexts, likePattern, MAX_SEARCH_TEXT, searchableText } = await import("../../server/utils/search.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: createFolder } = await import("../../server/mcp/tools/create_folder.ts")
const { default: listTool } = await import("../../server/mcp/tools/list_drops.ts")
const { default: updateTool } = await import("../../server/mcp/tools/update_drop.ts")
const { default: listHandler } = await import("../../server/api/drops/index.get.ts")
const { default: searchHandler } = await import("../../server/api/search.get.ts")

migrate()
const owner = { ...who, actorKind: "agent", actorName: "Claude Code" }
const mate = {
  ...who,
  userId: "mate",
  name: "Mate",
  email: "mate@example.com",
  actorKind: "browser",
  actorName: "Mate",
}
beforeEach(() => {
  reset()
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.who = owner
})

const rpc = mcpClient([publish, createFolder, listTool, updateTool])
async function call(tool, input) {
  const body = await rpc(tool, input)
  assert.ok(!body.error && !body.result.isError, JSON.stringify(body.error ?? body.result.content))
  return body.result.structuredContent
}
const folder = (title, extra = {}) =>
  call(createFolder, { title, ...(extra.folder ? {} : { lifetime: "review" }), ...extra })
const doc = (markdown, extra = {}) =>
  call(publish, { markdown, note: "Draft", ...(extra.folder ? {} : { lifetime: "review" }), ...extra })
const titles = (list) => list.map((drop) => drop.title).sort()
const textOf = (id) => sql.prepare("SELECT text FROM drop_texts WHERE drop_id = ?").get(id)?.text

function request(path) {
  const event = new H3Event(new Request(`https://drop.example${path}`))
  event.context.log = { set() {}, error() {} }
  return event
}

test("search reads a doc as text: no front matter, markup, tags, scripts or entities, and at most 64K characters", () => {
  assert.equal(
    searchableText(
      "markdown",
      "---\nsupersedes: x\n---\n# Plan\n\n- **Bold** [link text](https://x.dev) and `code`\n> quoted",
    ),
    "Bold link text and code quoted",
    "the title's H1 goes",
  )
  assert.equal(searchableText("markdown", "Intro\n\n# Not first"), "Intro Not first")
  assert.equal(
    searchableText(
      "html",
      "<title>Loose</title><html><head><title>T</title><style>p{}</style></head><body><h1>Menu</h1><p>Caf&eacute; Fish &amp; chips&#33;</p><script>alert(1)</script></body></html>",
    ),
    "Caf&eacute; Fish & chips!",
    "the title's <h1> goes",
  )
  assert.equal(searchableText("markdown", "word ".repeat(20_000)).length, MAX_SEARCH_TEXT)
})

test("search stops folding whitespace once the index is full", () => {
  const source = "word ".repeat(MAX_SEARCH_TEXT)
  const replace = vi.spyOn(String.prototype, "replace")
  try {
    assert.equal(searchableText("html", source), source.slice(0, MAX_SEARCH_TEXT))
    assert.ok(
      !replace.mock.calls.some(
        ([pattern], index) => String(pattern) === "/\\s+/g" && replace.mock.contexts[index] === source,
      ),
    )
  } finally {
    replace.mockRestore()
  }
})

test("search counts visible text after markup and whitespace and keeps complete characters", () => {
  const gap = " \n".repeat(2 * MAX_SEARCH_TEXT)
  const prefix = "a".repeat(MAX_SEARCH_TEXT - 1)
  for (const kind of ["html", "markdown"]) {
    assert.equal(searchableText(kind, `start${gap}end`), "start end")
    assert.equal(searchableText(kind, `${prefix}🚀${gap}end`), prefix)
    assert.equal(searchableText(kind, `${prefix}${gap}end`), prefix + " ")
  }
  assert.equal(searchableText("html", `<script>${prefix}${prefix}secret</script>Found`), "Found")
})

test("a board save indexes the merged scene without parsing it again", async () => {
  const made = await call(publish, {
    board: { items: [{ id: "old", type: "note", text: "First" }] },
    title: "Board",
    note: "Draft",
    lifetime: "review",
  })
  const drop = await findDrop(made.id)
  const parse = vi.spyOn(boards, "parseBoard")
  try {
    await writeBoard(drop, { who: owner, edit: { add: [{ type: "note", id: "new", text: "Second  note" }] } })
    assert.equal(textOf(made.id), "First Second note")
    assert.equal(parse.mock.calls.length, 1)
  } finally {
    parse.mockRestore()
  }
})

test.each([
  [`${"x".repeat(90)}needle after`, `…${"x".repeat(60)}needle after`],
  [`intro needle${"x".repeat(190)}`, `intro needle${"x".repeat(168)}…`],
  ["…needle after", "…needle after"],
  [`needle ${"😀".repeat(90)} end`, `needle ${"😀".repeat(90)} end`],
  [`needle ${"a".repeat(173)}`, `needle ${"a".repeat(173)}`],
])("a search snippet keeps the match and marks only real cuts (case %#)", async (text, expected) => {
  insertDrop("plan", { visibility: "private" })
  sql.prepare("INSERT INTO drop_texts (drop_id, text) VALUES (?, ?)").run("plan", text)
  const [hit] = await listDrops(owner, undefined, { query: "needle" })
  assert.equal(hit.snippet, expected)
})

test("a doc's text is searchable on its latest version only, with a snippet around the match", async () => {
  const v1 = await doc(
    `# Mortgage plan\n\n${"Some filler words here. ".repeat(10)}The bank offers a pineapple rate this month.`,
  )
  assert.match(textOf(v1.id), /pineapple rate/)
  const [hit] = await listDrops(owner, undefined, { query: "pineapple" })
  assert.equal(hit.id, v1.id)
  assert.match(hit.snippet, /^….*a pineapple rate this month\.$/)
  assert.equal(
    (await listDrops(owner, undefined, { query: "mortgage" }))[0].snippet,
    undefined,
    "a name match needs no snippet",
  )

  const v2 = await doc("# Mortgage plan\n\nThe bank offers a fixed rate now.", { previous: v1.id })
  assert.equal(v2.id, v1.id)
  assert.doesNotMatch(textOf(v2.id), /pineapple/, "the new version's text replaces the older one's")
  assert.deepEqual(await listDrops(owner, undefined, { query: "pineapple" }), [])
  assert.deepEqual(
    (await listDrops(owner, undefined, { query: "fixed rate" })).map((drop) => drop.id),
    [v2.id],
  )
  assert.deepEqual(
    (await listDrops(owner, undefined, { query: "mortgage fixed" })).map((drop) => drop.id),
    [v2.id],
    "words may match the name or the text",
  )
})

test("another person's private drop never matches, by title or by text; team drops and drops in team folders do", async () => {
  state.mode = "team"
  await doc("# Secret roadmap\n\nThe launch codeword is zebra.", { share: "private" })
  const team = await doc("# Team notes\n\nWe agreed on zebra stripes.")
  const shared = await folder("Shared specs", { share: "team" })
  const sub = await folder("Drafts", { folder: shared.id, share: "private" })
  const inside = await doc("# Inner draft\n\nZebra crossings go here.", { folder: sub.id, share: "private" })
  const hidden = await folder("Private folder", { share: "private" })
  await doc("# Hidden draft\n\nMore zebra.", { folder: hidden.id, share: "private" })
  const link = await doc("# Link only\n\nZebra by link.", { share: "public" })

  const found = await searchEverything(mate, "zebra")
  assert.deepEqual(titles(found), ["Inner draft", "Link only", "Team notes"], "a public link reaches the team too")
  assert.equal(found.find((drop) => drop.id === team.id).owner.name, "Owner")
  assert.deepEqual(
    found.find((drop) => drop.id === inside.id).path.map((crumb) => crumb.title),
    ["Shared specs", "Drafts"],
  )
  assert.deepEqual(await searchEverything(mate, "secret roadmap"), [], "not by title either")
  assert.deepEqual(
    await searchEverything({ ...mate, role: "admin" }, "secret"),
    [],
    "admins don't find private drops here",
  )
  // Your own come first, private ones included.
  assert.equal((await searchEverything(owner, "zebra")).length, 5)

  // On a personal Drop the team shares reach nobody, and a public link joins once you've opened it, like Shared with me.
  state.mode = "personal"
  assert.deepEqual(await searchEverything(mate, "zebra"), [])
  await recordSharedVisit(await findDrop(link.id), mate)
  assert.deepEqual(titles(await searchEverything(mate, "zebra")), ["Link only"])
})

test("the Trash, review, quarantine and banned owners keep drops out of search", async () => {
  state.mode = "team"
  const team = await doc("# Kiwi plan", { share: "team" })
  const box = await folder("Kiwi folder", { share: "team" })
  await doc("# Kiwi inside", { folder: box.id })
  assert.equal((await searchEverything(mate, "kiwi")).length, 3)

  state.who = who
  await updateDrop(await findDrop(box.id), who, { trashed: true })
  assert.deepEqual(
    titles(await searchEverything(mate, "kiwi")),
    ["Kiwi plan"],
    "a folder in the Trash takes what it holds along",
  )
  assert.deepEqual(
    titles(await listDrops(owner, undefined, { query: "kiwi" })),
    ["Kiwi plan"],
    "your own search skips the Trash too",
  )

  // A public link waiting for review still reaches the team on a team Drop, and nobody on a personal one.
  sql.prepare("UPDATE drops SET share = 'public', share_review = 'pending' WHERE id = ?").run(team.id)
  assert.deepEqual(titles(await searchEverything(mate, "kiwi")), ["Kiwi plan"])
  state.mode = "personal"
  await recordSharedVisit({ ...(await findDrop(team.id)), shareReview: null }, mate)
  assert.deepEqual(await searchEverything(mate, "kiwi"), [])
  state.mode = "team"
  sql.prepare("UPDATE drops SET share = 'team', share_review = NULL, quarantined_at = 1 WHERE id = ?").run(team.id)
  assert.deepEqual(await searchEverything(mate, "kiwi"), [])
  sql.prepare("UPDATE drops SET quarantined_at = NULL WHERE id = ?").run(team.id)
  sql.prepare("UPDATE user SET banned = 1 WHERE id = 'owner'").run()
  assert.deepEqual(await searchEverything(mate, "kiwi"), [])
})

test("a label finds its drop before newer mentions, even with a one-result limit", async () => {
  const box = await folder("Research", { share: "private" })
  const plan = await doc("# Launch plan\n\nShip the prototype", { folder: box.id, share: "private" })
  const label = plan.label.id
  const mention = await doc(`# ${label}`, { share: "private" })
  const [first] = await searchEverything(owner, label.toLowerCase(), undefined, { limit: 1 })
  assert.equal(first?.id, plan.id)
  assert.deepEqual(titles(await searchEverything(mate, label)), [])
  assert.equal((await call(listTool, { query: `${label} prototype`, folder: box.id })).drops[0]?.id, plan.id)
  await call(updateTool, { id: plan.id, trash: true })
  await call(updateTool, { id: mention.id, trash: true })
  sql.prepare("UPDATE drops SET trashed_at = trashed_at + 1 WHERE id = ?").run(mention.id)
  assert.equal((await call(listTool, { query: label, trash: true, limit: 1 })).drops[0]?.id, plan.id)
})

test("exact titles preserve numeric references", async () => {
  insertDrop("literal", { title: "PR #12", updated_at: 1 })
  insertDrop("normalized", { title: "PR 12", updated_at: 2 })
  assert.deepEqual(titles(await listDrops(owner, undefined, { query: "pr #12", limit: 1 })), ["PR #12"])
})

test("exact titles outrank newer partial matches before the result limit", async () => {
  insertDrop("exact", { title: "Budget Review", updated_at: 1 })
  insertDrop("partial", { title: "Budget review notes", updated_at: 2 })
  insertDrop("note", { title: "Minutes", note: "Budget review", updated_at: 3 })
  const hits = await listDrops(owner, undefined, { query: "budget review", limit: 1 })
  assert.deepEqual(titles(hits), ["Budget Review"])
})

test("search reads a drop's text only when names leave room on the page", async () => {
  const text = sql.prepare("INSERT INTO drop_texts (drop_id, text) VALUES (?, ?)")
  for (const [id, title, at] of [
    ["named1", "Kiwi budget", 5],
    ["named2", "Kiwi launch", 4],
    ["named3", "Kiwi notes", 3],
    ["text1", "Pear", 7],
    ["text2", "Plum", 6],
  ]) {
    insertDrop(id, { title, updated_at: at })
    text.run(id, "The kiwi harvest starts in May.")
  }
  let read = 0
  sql.function("read_text", (value) => (read++, value))
  const textsRead = () => {
    const search = queries.find(({ query }) => query.includes('"drop_texts"."text" LIKE'))
    read = 0
    sql
      .prepare(search.query.replaceAll('"drop_texts"."text" LIKE', 'read_text("drop_texts"."text") LIKE'))
      .all(...search.params)
    return read
  }

  queries.length = 0
  const page = await listDrops(owner, undefined, { query: "kiwi", limit: 3 })
  assert.deepEqual(
    page.map((drop) => [drop.id, drop.snippet]),
    [
      ["named1", undefined],
      ["named2", undefined],
      ["named3", undefined],
    ],
  )
  assert.equal(textsRead(), 0, "three names fill a page of three")

  queries.length = 0
  const more = await listDrops(owner, undefined, { query: "kiwi", limit: 4 })
  assert.deepEqual(
    more.map((drop) => [drop.id, drop.snippet]),
    [
      ["named1", undefined],
      ["named2", undefined],
      ["named3", undefined],
      ["text1", "The kiwi harvest starts in May."],
    ],
    "names first, then the newest text match",
  )
  assert.equal(textsRead(), 2, "only the drops whose name misses the word")
})

test("a folder's search finds text below it, and the search API needs a signed-in person", async () => {
  state.mode = "team"
  const box = await folder("Research", { share: "team" })
  const sub = await folder("Notes", { folder: box.id })
  await doc("# Interview 3\n\nShe asked about offline mode twice.", { folder: sub.id })
  await doc("# Elsewhere\n\nOffline mode again.", { share: "private" })

  state.who = mate
  const below = await listHandler(request(`/api/drops?folder=${box.id}&q=offline`))
  assert.deepEqual(
    below.map((drop) => [drop.title, drop.path.map((crumb) => crumb.title)]),
    [["Interview 3", ["Notes"]]],
  )
  assert.match(below[0].snippet, /offline mode twice/)
  assert.deepEqual(titles(await searchHandler(request("/api/search?q=offline"))), ["Interview 3"])

  state.who = null
  await assert.rejects(searchHandler(request("/api/search?q=offline")), (error) => error.status === 401)
})

test("a kind filter keeps those kinds at any depth, with words or without", async () => {
  const box = await folder("Launch")
  const sub = await folder("Mocks", { folder: box.id })
  await doc("# Plan\n\nShip the landing.", { folder: box.id })
  await call(publish, { html: "<h1>Landing</h1><p>Ship the landing.</p>", note: "Mock", folder: sub.id })

  const inBox = (query) => listHandler(request(`/api/drops?folder=${box.id}&${query}`))
  assert.deepEqual(titles(await inBox("kind=html")), ["Landing"], "below the folder, with no words")
  assert.deepEqual(titles(await inBox("kind=markdown,folder")), ["Mocks", "Plan"], "kinds add up")
  assert.deepEqual(titles(await inBox("kind=html&q=plan")), [], "words and kinds both hold")
  assert.deepEqual(titles(await inBox("kind=nope")), ["Mocks", "Plan"], "an unknown kind is left out")
  assert.deepEqual(titles(await searchHandler(request("/api/search?kind=html"))), ["Landing"])
  assert.deepEqual(titles(await searchHandler(request("/api/search?q=ship&kind=markdown"))), ["Plan"])
  assert.deepEqual(await searchHandler(request("/api/search?kind=nope")), [], "no words and no kinds find nothing")
})

test("list_drops filters a folder by kind below its direct children", async () => {
  const box = await folder("Launch")
  const sub = await folder("Design", { folder: box.id })
  await doc("# Brief", { folder: sub.id })
  await doc("# Elsewhere")

  assert.deepEqual(titles((await call(listTool, { folder: box.id })).drops), ["Design"])
  const found = await call(listTool, { folder: box.url, kind: "markdown" })
  assert.deepEqual(titles(found.drops), ["Brief"])
  assert.equal(found.drops[0].folder, "Design")
})

test("list_drops finds a saved link by its current URL and PR number", async () => {
  const url = "https://github.com/acme/store/pull/456"
  const link = await call(publish, { link: { url }, title: "Checkout", note: "Review", lifetime: "review" })
  for (const query of ["#456", "store#456", url]) {
    const found = await call(listTool, { query, kind: "link" })
    assert.deepEqual(
      found.drops.map((drop) => drop.id),
      [link.id],
      query,
    )
  }
  await call(updateTool, { id: link.id, url: "https://github.com/acme/store/pull/789" })
  assert.equal((await call(listTool, { query: "#456" })).total, 0)
  assert.equal((await call(listTool, { query: "#789" })).total, 1)
  await call(updateTool, { id: link.id, trash: true })
  assert.equal((await call(listTool, { trash: true, query: "#789" })).total, 1)
})

test("agents find docs by their text too", async () => {
  await doc("# Weekly sync\n\nWe postponed the giraffe migration.")
  const listed = await call(listTool, { query: "giraffe" })
  assert.deepEqual(
    listed.drops.map((drop) => drop.title),
    ["Weekly sync"],
  )
  assert.match(listed.drops[0].match, /giraffe migration/)
})

test("a drop matches its links, its version notes, the words of a route, and its PR's number", async () => {
  const pr = await doc("# Account page against main\n\n![Before](https://drop.example/f/a.png)", {
    note: "First captures",
  })
  await call(updateTool, {
    id: pr.id,
    resources: [
      { url: "https://github.com/acme/app/pull/12", title: "PR #12" },
      { url: "https://pr-12.preview.example.com/accountsettings", title: "Preview" },
    ],
  })
  await doc("# Account page against main\n\nUnchanged screenshots.", {
    previous: pr.id,
    note: "Fresh captures at 7c0e930",
  })
  const other = await doc("# Weekly notes\n\nWe should tidy up the account settings.")
  const ids = async (query) => (await listDrops(owner, undefined, { query })).map((drop) => drop.id)

  assert.deepEqual(
    await ids("account settings"),
    [pr.id, other.id],
    "a link's /accountsettings ranks above words in a text",
  )
  assert.deepEqual(await ids("accountsettings"), [pr.id])
  assert.deepEqual(await ids("pr-12.preview"), [pr.id], "the preview link")
  assert.deepEqual(await ids("12"), [pr.id], "a bare PR number finds the PR link")
  assert.deepEqual(await ids("#12"), [pr.id])
  assert.deepEqual(await ids("app#12"), [pr.id])
  assert.deepEqual(await ids("app#15"), [])
  assert.deepEqual(await ids("7c0e930"), [pr.id], "the latest version's note")
  assert.deepEqual(await ids("first captures"), [pr.id], "an earlier version's note")

  const listed = await call(listTool, { query: "account settings" })
  assert.deepEqual(
    listed.drops.map((drop) => drop.id),
    [pr.id, other.id],
  )
  assert.equal(listed.drops[0].match, undefined, "a link match needs no snippet")
  assert.deepEqual(titles(await searchHandler(request("/api/search?q=12"))), ["Account page against main"])

  // D1 binds at most 100 parameters a query, and a search takes ten words.
  state.mode = "team"
  queries.length = 0
  await searchEverything(mate, Array.from({ length: 12 }, (_, n) => `app#${n}`).join(" "))
  assert.ok(Math.max(...queries.map((query) => query.params.length)) <= 100)
})

test("links on any host match: a merge request on a self-hosted forge, a fixed staging page, a local server", async () => {
  const review = await doc("# Invoices review")
  await call(updateTool, {
    id: review.id,
    resources: [
      { url: "https://git.example.org/shop/storefront/-/merge_requests/34", title: "MR !34" },
      { url: "https://staging.example.org/billing/invoices", title: "Staging" },
      { url: "http://localhost:4000/admin/userroles", title: "Local" },
    ],
  })
  const other = await doc("# Notes\n\nCheck the billing invoices and user roles later.")
  const ids = async (query) => (await listDrops(owner, undefined, { query })).map((drop) => drop.id)

  assert.deepEqual(await ids("storefront#34"), [review.id], "a repository and number find a merge request link")
  assert.deepEqual(await ids("#34"), [review.id])
  assert.deepEqual(await ids("storefront#35"), [])
  assert.deepEqual(await ids("billing invoices"), [review.id, other.id], "a staging page's route ranks first")
  assert.deepEqual(await ids("user roles"), [review.id, other.id], "and a local one's")
  assert.deepEqual(await ids("staging.example.org"), [review.id])
})

test("a drop matches its links' URLs and titles, not the JSON that stores them", async () => {
  const guide = await doc("# Writing guide\n\nEvery page needs a title and a short url.")
  for (let n = 0; n < 31; n++)
    insertDrop(`linked${n}`, {
      visibility: "private",
      title: `Review ${n}`,
      resources: JSON.stringify([{ url: `https://github.com/acme/app/pull/${n}`, title: `PR #${n}` }]),
    })
  const ids = async (query) => (await listDrops(owner, undefined, { query })).map((drop) => drop.id)

  assert.deepEqual(await ids("title"), [guide.id], "the key `title` is in every drop with links")
  assert.deepEqual(await ids("url"), [guide.id], "and so is `url`")
  assert.deepEqual(
    (await searchEverything(owner, "title")).map((drop) => drop.id),
    [guide.id],
  )
  assert.equal((await ids("acme/app/pull")).length, 31, "the URLs still match")

  const quoted = await doc("# Account page")
  await call(updateTool, {
    id: quoted.id,
    resources: [{ url: "https://pr-3.preview.example.com/", title: 'Before/after: "accountsettings"' }],
  })
  assert.deepEqual(await ids('"accountsettings"'), [quoted.id], "a quoted title matches without its JSON escapes")
  assert.deepEqual(await ids('after: "accountsettings"'), [quoted.id])
})

test("the hourly schedule indexes text docs published before search, once each", async () => {
  insertDrop("old", { visibility: "private", title: "Old plan" })
  objects.set("old.md", { body: new Blob(["# Old plan\n\nA forgotten llama paragraph."]), uploadedAt: new Date() })
  insertDrop("lost", { visibility: "private", title: "Lost plan" })
  objects.delete("lost.md")
  insertDrop("pic", { visibility: "private", kind: "image", blob_key: "pic.png", filename: "pic.png" })
  assert.deepEqual(await listDrops(owner, undefined, { query: "llama" }), [])

  assert.deepEqual(await indexMissingTexts(), { indexed: 2 }, "the image has no text to index")
  assert.equal(textOf("lost"), "", "a missing file indexes as empty, so it isn't retried")
  assert.deepEqual(
    (await listDrops(owner, undefined, { query: "llama" })).map((drop) => drop.id),
    ["old"],
  )
  assert.deepEqual(await indexMissingTexts(), { indexed: 0 })
})

test("indexing skips a file replaced while it was being read", async () => {
  insertDrop("old")
  state.holdWrites = () => {
    sql.prepare("UPDATE drops SET kind = 'image', blob_key = 'new.png' WHERE id = 'old'").run()
  }

  const result = await indexMissingTexts()
  assert.equal(textOf("old"), undefined)
  assert.deepEqual(result, { indexed: 0 })
})

test("deleting a doc during indexing does not stop the rest of the batch", async () => {
  insertDrop("gone")
  insertDrop("next")
  state.holdWrites = () => {
    sql.prepare("DELETE FROM drops WHERE id = 'gone'").run()
  }

  assert.deepEqual(await indexMissingTexts(), { indexed: 1 })
  assert.equal(textOf("gone"), undefined)
  assert.equal(typeof textOf("next"), "string")
})

test("a doc whose file can't be read stays unindexed, and the next run indexes it", async () => {
  insertDrop("flaky", { visibility: "private", title: "Flaky plan" })
  const file = objects.get("flaky.md")
  objects.set("flaky.md", { ...file, body: { arrayBuffer: () => Promise.reject(new Error("read reset")) } })
  const first = await indexMissingTexts()
  assert.deepEqual(first, { indexed: 0, failed: [{ drop: "flaky", error: "read reset" }] })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_texts WHERE drop_id = 'flaky'").get().n, 0)
  objects.set("flaky.md", file)
  assert.deepEqual(await indexMissingTexts(), { indexed: 1 })
})

test("a long search word becomes a LIKE pattern D1 accepts, at most 50 bytes, cut on whole characters and escapes", () => {
  const bytes = (text) => new TextEncoder().encode(text).length
  assert.equal(likePattern("plan"), "%plan%")
  assert.equal(likePattern("50%_off"), "%50\\%\\_off%")
  for (const word of ["a".repeat(300), "é".repeat(100), "🚀".repeat(40), "%".repeat(60)]) {
    const pattern = likePattern(word)
    assert.ok(bytes(pattern) <= 50, `${bytes(pattern)} bytes`)
    assert.doesNotMatch(pattern, /\\%$/)
  }
  assert.equal(likePattern("a".repeat(300)), `%${"a".repeat(48)}%`)
  assert.equal(likePattern("a".repeat(43), "🌍x"), `%${"a".repeat(43)}%🌍%`)
  assert.equal(likePattern("a".repeat(46) + "_x"), `%${"a".repeat(46)}\\_%`)
  assert.equal(likePattern("app", "12"), "%app%12%", "later parts may come anywhere after")
  assert.equal(likePattern("a".repeat(47), "12"), `%${"a".repeat(47)}%`, "never ends on a lone separator")
})
