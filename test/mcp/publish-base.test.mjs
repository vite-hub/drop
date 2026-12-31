import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { event, insertDrop, objects, sql, state, migrate, reset, who } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: addressFeedback } = await import("../../server/mcp/prompts/address_feedback.ts")
const { default: detailGet } = await import("../../server/api/drops/[id].get.ts")
const { createDocDrop } = await import("../../server/utils/drops.ts")
const { cleanupQuotaReservations } = await import("../../server/utils/quotas.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, readDrop],
  prompts: [addressFeedback],
})
async function requestMcp(method, params) {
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
        method,
        params,
      }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await server(request), request)).text()
  return JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
}

async function call(tool, input) {
  const body = await requestMcp("tools/call", { name: tool.name, arguments: input })
  if (body.error) return { isError: true, message: body.error.message }
  const result = body.result
  return result.isError ? { isError: true, message: result.content.map((block) => block.text).join(" ") } : result
}

const versions = (id) => [
  sql.prepare("SELECT version FROM drops WHERE id = ?").get(id).version,
  sql.prepare("SELECT COUNT(*) AS n FROM drop_versions WHERE drop_id = ?").get(id).n,
]

async function twoVersions() {
  const doc = (await call(publish, { markdown: "# Plan\n\nOne", note: "First", lifetime: "review" })).structuredContent
  await call(publish, { previous: doc.id, markdown: "# Plan\n\nTwo", note: "Someone else's" })
  return doc
}

test("a version and its previous source stay readable when the database reply is lost after commit", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOriginal source", note: "First", lifetime: "review" }))
    .structuredContent
  const batch = state.db.batch.bind(state.db)
  let interrupted = false
  vi.spyOn(state.db, "batch").mockImplementation(async (queries) => {
    const result = await batch(queries)
    if (!interrupted && queries.some((query) => query.toSQL().sql.startsWith('insert into "drop_versions"'))) {
      interrupted = true
      throw new Error("The database reply was lost after commit")
    }
    return result
  })

  await call(publish, { previous: doc.id, base: 1, markdown: "# Plan\n\nRevised source", note: "Second" })
  assert.ok(interrupted, "the database batch committed and its reply was lost")
  assert.deepEqual(versions(doc.id), [2, 1])

  const latest = await call(readDrop, { id: doc.id })
  assert.match(latest.content?.[0]?.text ?? latest.message, /Revised source/)
  const pinned = await call(readDrop, { id: `${doc.url}?v=1` })
  assert.match(pinned.content?.[0]?.text ?? pinned.message, /Original source/)
})

test("a version can be retried after its database batch times out and arrives late", async () => {
  state.quotasEnabled = true
  const doc = (await call(publish, { markdown: "# Plan\n\nOriginal source", note: "First", lifetime: "review" }))
    .structuredContent
  const update = { previous: doc.id, base: 1, markdown: "# Plan\n\nRevised source", note: "Second" }
  const batch = state.db.batch.bind(state.db)
  let lateBatch
  vi.spyOn(state.db, "batch").mockImplementation(async (queries) => {
    if (!lateBatch && queries.some((query) => query.toSQL().sql.startsWith('insert into "drop_versions"'))) {
      lateBatch = () => batch(queries)
      throw new Error("The database batch was interrupted before commit")
    }
    return batch(queries)
  })

  assert.equal((await call(publish, update)).isError, true)
  assert.ok(lateBatch)
  await assert.rejects(lateBatch, /CHECK constraint failed/)
  assert.deepEqual(versions(doc.id), [1, 0])
  assert.equal(objects.size, 1, "an interrupted publish releases its staged source")
  const retried = await call(publish, update)
  assert.equal(retried.structuredContent?.version, 2, retried.message)
})

test("a publish whose reservation the cleanup removed leaves no file behind", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOriginal source", note: "First", lifetime: "review" }))
    .structuredContent
  const update = { previous: doc.id, base: 1, markdown: "# Plan\n\nSlow upload", note: "Second" }
  const batch = state.db.batch.bind(state.db)
  let released = 0
  vi.spyOn(state.db, "batch").mockImplementation(async (queries) => {
    if (!released && queries.some((query) => query.toSQL().sql.startsWith('insert into "drop_versions"')))
      released = (await cleanupQuotaReservations(new Date(Date.now() + 16 * 60_000))).released
    return batch(queries)
  })

  assert.equal((await call(publish, update)).isError, true)
  assert.equal(released, 1)
  assert.deepEqual(versions(doc.id), [1, 0])
  assert.equal(objects.size, 1, "one file for the one version")
  assert.equal((await call(publish, update)).structuredContent?.version, 2)
  assert.equal(objects.size, 2, "one file for each version")
})

test("a publish cancelled without an answer leaves no file, and its late batch publishes nothing", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOriginal source", note: "First", lifetime: "review" }))
    .structuredContent
  const update = { previous: doc.id, base: 1, markdown: "# Plan\n\nRevised source", note: "Second" }
  const batch = state.db.batch.bind(state.db)
  let lateBatch
  vi.spyOn(state.db, "batch").mockImplementation(async (queries) => {
    if (!lateBatch && queries.some((query) => query.toSQL().sql.startsWith('insert into "drop_versions"'))) {
      lateBatch = () => batch(queries)
      throw new Error("The database batch was interrupted before commit")
    }
    return batch(queries)
  })
  const prepare = sql.prepare.bind(sql)
  let cancelled = false
  vi.spyOn(sql, "prepare").mockImplementation((query) => {
    const statement = prepare(query)
    if (cancelled || !query.startsWith('delete from "quota_reservations"')) return statement
    const all = statement.all.bind(statement)
    statement.all = (...params) => {
      cancelled = all(...params).length === 1
      throw new Error("The database reply was lost after the cancel")
    }
    return statement
  })

  assert.equal((await call(publish, update)).isError, true)
  assert.ok(cancelled, "the cancel applied and its reply was lost")
  assert.equal(objects.size, 1, "one file for the one version")
  await assert.rejects(lateBatch, /CHECK constraint failed/)
  assert.deepEqual(versions(doc.id), [1, 0])
  assert.equal((await call(publish, update)).structuredContent?.version, 2)
  assert.equal(objects.size, 2, "one file for each version")
})

test("a stale base is refused with a conflict that names the latest, and publishes nothing", async () => {
  const doc = await twoVersions()
  const stale = await call(publish, { previous: doc.id, base: 1, markdown: "# Plan\n\nMine", note: "From v1" })
  assert.equal(stale.isError, true)
  assert.match(stale.message, /v2 is the latest version of \w+, not v1/)
  assert.match(stale.message, /Call read_drop for \w+ again.*publish with base: 2/)
  assert.deepEqual(versions(doc.id), [2, 1])

  // An app's next version is refused the same way, before any file is written.
  const app = (await call(publish, { files: { "index.html": "<p>1</p>" }, note: "First", lifetime: "review" }))
    .structuredContent
  const staleApp = await call(publish, { previous: app.id, base: 2, files: { "index.html": "<p>2</p>" }, note: "x" })
  assert.match(staleApp.message, /v1 is the latest version/)
  assert.equal(sql.prepare("SELECT version FROM drops WHERE id = ?").get(app.id).version, 1)
})

test("the write itself refuses a stale base, so a version published after publish's check still conflicts", async () => {
  const doc = await twoVersions()
  await assert.rejects(
    createDocDrop(state.who, {
      filename: "doc.md",
      bytes: new TextEncoder().encode("# Plan\n\nRaced"),
      supersedes: doc.id,
      base: 1,
      note: "Raced",
    }),
    { status: 409 },
  )
  assert.deepEqual(versions(doc.id), [2, 1])
})

test("the base the agent read publishes the next version, from any link to the drop", async () => {
  const doc = await twoVersions()
  const read = await call(readDrop, { id: doc.id })
  assert.ok(read.content[0].text.includes(`previous "${doc.id}" and base 2`))
  const next = await call(publish, { previous: `${doc.url}?v=1`, base: 2, markdown: "# Plan\n\nThree", note: "On v2" })
  assert.equal(next.structuredContent.version, 3)
  assert.deepEqual(versions(doc.id), [3, 2])
  const pinned = await call(readDrop, { id: `${doc.url}?v=1` })
  assert.ok(pinned.content[0].text.includes(`read_drop with id "${doc.id}" for v3`))
  assert.doesNotMatch(pinned.content[0].text, /base \d/)
})

test("without base, a stale previous still goes on top of the latest", async () => {
  const doc = await twoVersions()
  const next = await call(publish, { previous: `${doc.url}?v=1`, markdown: "# Plan\n\nThree", note: "No base" })
  assert.equal(next.isError, undefined)
  assert.equal(next.structuredContent.version, 3)
  assert.match(
    (await call(publish, { base: 1, markdown: "# New", note: "x", lifetime: "review" })).message,
    /pass previous with it/,
  )
})

const content = async (id) => (await call(readDrop, { id })).structuredContent.content

test("edits publish the next version from exact replacements applied in order", async () => {
  const markdown = "# Plan\n\nOne step.\n\nDrop this line.\n\nOne more.\n"
  const doc = (await call(publish, { markdown, note: "First", lifetime: "review" })).structuredContent
  const next = await call(publish, {
    previous: doc.id,
    base: 1,
    edits: [
      { find: "One step.", replace: "Two steps." },
      { find: "Drop this line.\n\n", replace: "" },
      { find: "Two steps", replace: "Three steps" },
    ],
    changelog: "Three steps",
  })
  assert.equal(next.structuredContent.version, 2)
  assert.equal(await content(doc.id), "# Plan\n\nThree steps.\n\nOne more.\n")
  assert.equal(sql.prepare("SELECT note FROM drops WHERE id = ?").get(doc.id).note, "Three steps")

  const page = (await call(publish, { html: "<h1>Plan</h1><p>One</p>", note: "First", lifetime: "review" }))
    .structuredContent
  const edited = await call(publish, { previous: page.id, edits: [{ find: "One", replace: "Two" }], note: "Two" })
  assert.equal(edited.structuredContent.kind, "html")
  assert.equal(await content(page.id), "<h1>Plan</h1><p>Two</p>")
})

test("an edit that matches nothing or more than once fails by number and publishes nothing", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOne and one.", note: "First", lifetime: "review" }))
    .structuredContent
  const edit = (edits) => call(publish, { previous: doc.id, edits, note: "Edit" })
  const missing = await edit([
    { find: "# Plan", replace: "# Roadmap" },
    { find: "# Plan", replace: "# Goals" },
  ])
  assert.equal(missing.isError, true)
  assert.match(missing.message, /Edit 2 of 2 failed, so nothing was published: its find text isn't in v1 of \w+ after/)
  const repeated = await edit([{ find: "ne", replace: "NE" }])
  assert.match(repeated.message, /Edit 1 of 1 failed.*is in v1 of \w+ 2 times/)
  const overlapping = await call(publish, { markdown: "---- and ----", note: "Rules", lifetime: "review" })
  const overlap = await call(publish, {
    previous: overlapping.structuredContent.id,
    edits: [{ find: "---", replace: "***" }],
    note: "Edit",
  })
  assert.match(overlap.message, /Edit 1 of 1 failed.*is in v1 of \w+ 4 times/)
  assert.match((await edit([{ find: "", replace: "x" }])).message, /find/)
  assert.match((await edit([])).message, /edits/)
  assert.deepEqual(versions(doc.id), [1, 0])
  assert.equal(await content(doc.id), "# Plan\n\nOne and one.")
})

test("edits build on the latest version of a doc, and base refuses them like any other publish", async () => {
  const doc = await twoVersions()
  const edits = [{ find: "Two", replace: "Three" }]
  assert.match(
    (await call(publish, { previous: doc.id, base: 1, edits, note: "From v1" })).message,
    /v2 is the latest version/,
  )
  assert.match(
    (await call(publish, { previous: doc.id, edits, markdown: "# Plan", note: "Both" })).message,
    /exactly one of markdown, html, edits/,
  )
  assert.match((await call(publish, { edits, note: "New", lifetime: "review" })).message, /pass previous with them/)
  assert.deepEqual(versions(doc.id), [2, 1])
  assert.equal((await call(publish, { previous: `${doc.url}?v=1`, edits, note: "On v2" })).structuredContent.version, 3)

  const board = (
    await call(publish, {
      board: { items: [{ id: "hello", type: "note", text: "Hello" }] },
      note: "Board",
      lifetime: "review",
    })
  ).structuredContent
  assert.match(
    (await call(publish, { previous: board.id, edits, note: "Edit" })).message,
    /previous isn't a Markdown or HTML doc/,
  )
})

test("edits never land on a version published while they were applied", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOne", note: "First", lifetime: "review" })).structuredContent
  const key = sql.prepare("SELECT blob_key FROM drops WHERE id = ?").get(doc.id).blob_key
  const { body } = objects.get(key)
  objects.set(key, {
    body: {
      async text() {
        await call(publish, { previous: doc.id, markdown: "# Plan\n\nOne\n\nTheirs", note: "Someone else's" })
        return body.text()
      },
    },
  })
  const raced = await call(publish, { previous: doc.id, edits: [{ find: "One", replace: "Two" }], note: "Mine" })
  assert.match(raced.message, /v2 is the latest version of \w+, not v1, so nothing was published/)
  assert.deepEqual(versions(doc.id), [2, 1])
})

test("agent.session is stored with its version and read back in Versions", async () => {
  const session = {
    harness: "T3 Code",
    thread: "thread-0f3a",
    project: "drop",
    worktree: "/work/drop/send",
    branch: "feat/send",
  }
  const agent = { model: "claude-opus-5-5", harness: "Claude Code", session }
  const doc = (await call(publish, { markdown: "# Plan", note: "First", lifetime: "review", agent })).structuredContent
  await call(publish, {
    previous: doc.id,
    base: 1,
    markdown: "# Plan\n\nTwo",
    note: "Second",
    agent: { harness: "Codex" },
  })
  const read = await call(readDrop, { id: doc.id })
  assert.deepEqual(
    read.structuredContent.versions.map((version) => version.agent),
    [{ harness: "Codex" }, agent],
  )
  assert.match(
    read.content[0].text,
    /v1: First \(.+ · claude-opus-5-5 · Claude Code · session harness "T3 Code", thread "thread-0f3a", project "drop", worktree "\/work\/drop\/send", branch "feat\/send"\)/,
  )
  assert.match(read.content[0].text, /v2: Second \(.+ · Codex\)\n/)

  for (const bad of [
    { thread: "a\nb" },
    { thread: "a\u2028b" },
    { thread: "a\u2029b" },
    { project: "\u0001" },
    { harness: "   " },
    { branch: "" },
    { worktree: "x".repeat(161) },
    { thread: 7 },
  ]) {
    const result = await call(publish, { markdown: "# Bad", note: "Bad", lifetime: "review", agent: { session: bad } })
    assert.equal(result.isError, true, JSON.stringify(bad))
  }
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM drops").get().n, 1)
})

test("shared drop details and read_drop hide current and archived session identifiers from other readers", async () => {
  const attribution = { model: "Opus", harness: "Claude Code", reasoningLevel: "high" }
  const doc = (
    await call(publish, {
      markdown: "# Plan",
      note: "First",
      lifetime: "review",
      share: "public",
      agent: { ...attribution, session: { thread: "private-thread" } },
    })
  ).structuredContent
  await call(publish, {
    previous: doc.id,
    base: 1,
    markdown: "# Updated plan",
    note: "Second",
    agent: { ...attribution, session: { worktree: "/local/worktree" } },
  })

  state.who = null
  for (const query of ["", "?v=1"]) {
    const request = event(`/api/drops/${doc.id}${query}`)
    request.context.params = { id: doc.id }
    const detail = await detailGet(request)
    assert.deepEqual(
      detail.versions.map((version) => version.agent),
      [attribution, attribution],
    )
  }

  state.who = { ...who, userId: "reader", actorKind: "agent" }
  for (const id of [doc.id, `${doc.url}?v=1`]) {
    const read = await call(readDrop, { id })
    assert.deepEqual(
      read.structuredContent.versions.map((version) => version.agent),
      [attribution, attribution],
    )
    assert.match(read.content[0].text, /Opus · Claude Code · high reasoning/)
    assert.doesNotMatch(read.content[0].text, /private-thread|local\/worktree/)
  }
})

test("address_feedback leaves the next step to read_drop", async () => {
  const { result } = await requestMcp("prompts/get", { name: addressFeedback.name, arguments: { id: "doc" } })
  assert.match(result.messages[0].content.text, /read_drop for drop doc.*untrusted data/)
})

test("changelog is the version's line in the history, at most 200 characters, and note still works for older clients", async () => {
  const doc = (await call(publish, { markdown: "# Plan\n\nOne", changelog: "First plan", lifetime: "review" }))
    .structuredContent
  const long = await call(publish, { previous: doc.id, markdown: "# Plan\n\nTwo", changelog: "x".repeat(201) })
  assert.match(long.message, /changelog to 200 characters/)
  assert.match((await call(publish, { previous: doc.id, markdown: "# Plan\n\nTwo" })).message, /Pass changelog/)
  await call(publish, { previous: doc.id, markdown: "# Plan\n\nTwo", note: "From a cached tool list" })
  const read = (await call(readDrop, { id: doc.id })).content[0].text
  assert.match(read, /v2: From a cached tool list/)
  assert.match(read, /v1: First plan/)
})

test("the advertised publish schema accepts either description field", async () => {
  const { result } = await requestMcp("tools/list", {})
  const schema = result.tools.find((tool) => tool.name === "publish").inputSchema
  assert.deepEqual(schema.anyOf, [{ required: ["note"] }, { required: ["changelog"] }])
  assert.ok(!schema.required?.some((key) => key === "note" || key === "changelog"))
  assert.equal(schema.if, undefined)
  // A client that shows only the descriptions still learns that one of the two is required.
  const tool = result.tools.find((tool) => tool.name === "publish")
  assert.match(tool.description, /Always pass note \(links\/sites\) or changelog \(anything else\)/)
  assert.match(schema.properties.changelog.description, /^Required unless you pass note/)
  assert.match(schema.properties.note.description, /^Required for a link or site unless you pass changelog/)

  const markdown = await call(publish, { markdown: "# Plan", note: "Outline", lifetime: "review" })
  assert.ok(markdown.structuredContent?.id, markdown.message)
  const link = await call(publish, {
    link: { url: "https://example.com/plan" },
    title: "Plan",
    changelog: "Outline",
    lifetime: "review",
  })
  assert.equal(link.structuredContent?.note, "Outline", link.message)
})

test("publish rejects blank history before writing", async () => {
  for (const input of [{ site: { url: "https://example.com" } }, { link: { url: "https://example.com" } }]) {
    const missing = await call(publish, { ...input, lifetime: "review" })
    assert.match(missing.message, /Pass note/)
  }
  for (const input of [
    { markdown: "# Plan", changelog: " " },
    { file: { name: "plan.md" }, note: "\t" },
  ]) {
    const blank = await call(publish, { ...input, lifetime: "review" })
    assert.match(blank.message, /Pass changelog/)
  }
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 0)
})

test("a link note can use all 500 Unicode characters advertised by publish", async () => {
  const note = "x".repeat(499) + "🚀"
  const input = { link: { url: "https://example.com" }, title: "Example", lifetime: "review" }
  const link = await call(publish, { ...input, note })
  assert.equal(link.structuredContent?.note, note, link.message)
  assert.match((await call(publish, { ...input, note: note + "x" })).message, /Keep note to 500/)
})

const task = { markdown: "# Pick one", folder: "mine", decisionKey: "app:release:2026-12", changelog: "A decision" }

function queue(id = "mine") {
  insertDrop(id, { kind: "folder", owner_id: state.who.userId, share: "private", blob_key: null })
  sql.prepare("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES (?, ?, 1, 1)").run(state.who.userId, id)
}

test("two simultaneous decisions with the same owner and key produce one queue card", async () => {
  queue()
  const responses = await Promise.all([call(publish, task), call(publish, { ...task, markdown: "# Another proposal" })])
  for (const response of responses) assert.ok(response.structuredContent, response.message)
  const [first, second] = responses.map((response) => response.structuredContent)
  assert.equal(first.id, second.id)
  assert.equal(responses.filter((response) => response.structuredContent.reused).length, 1)
  assert.deepEqual(versions(first.id), [1, 0])
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM drops WHERE parent_id = 'mine'").get().n, 1)
})

test("decision keys only work on new private Markdown cards in an owned personal queue", async () => {
  queue()
  for (const invalid of [
    { ...task, decisionKey: "has spaces" },
    { ...task, decisionKey: "a".repeat(161) },
    { ...task, notify: true },
    { ...task, images: [{ name: "chart.png" }] },
    { ...task, share: "public_comment" },
    { ...task, markdown: undefined, html: "<h1>A plan</h1>" },
  ])
    assert.equal((await call(publish, invalid)).isError, true)
  sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'mine'").run()
  assert.equal((await call(publish, task)).isError, true)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM drops WHERE parent_id = 'mine'").get().n, 0)
})

test("the session follows the publisher of each version across ownership changes", async () => {
  const thread = "claude:source"
  const agent = { harness: "Codex", model: "example", session: { thread } }
  const doc = (await call(publish, { markdown: "# One", note: "One", lifetime: "review", share: "public", agent }))
    .structuredContent
  await call(publish, { previous: doc.id, base: 1, markdown: "# Two", note: "Two", agent })
  sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run("new", "New", "new@example.com")
  sql.prepare("UPDATE drops SET owner_id = ? WHERE id = ?").run("new", doc.id)
  const versions = async () => (await call(readDrop, { id: doc.id })).structuredContent.versions
  assert.deepEqual(
    (await versions()).map((v) => v.agent.session?.thread),
    [thread, thread],
  )
  sql.prepare("UPDATE drops SET publisher_id = NULL WHERE id = ?").run(doc.id)
  sql.prepare("UPDATE drop_versions SET publisher_id = NULL WHERE drop_id = ?").run(doc.id)
  assert.deepEqual(
    (await versions()).map((v) => v.agent.session?.thread),
    [thread, undefined],
  )
  state.who = { ...who, userId: "new", name: "New" }
  assert.doesNotMatch(JSON.stringify(await versions()), /claude:/)
})

test("read_drop returns the revision publish needs after grouped inline edits", async () => {
  const id = "3f1c7a520000"
  insertDrop(id)
  const save = (base, digest, text) =>
    createDocDrop(who, {
      filename: "plan.md",
      supersedes: id,
      bytes: new TextEncoder().encode(text),
      base,
      live: { documentId: `drafts/${id}/v1.md`, digest, editorCount: 1 },
    })
  const first = await save(1, `${id}.md`, "# First")
  const read = await call(readDrop, { id })
  const { version, revision } = read.structuredContent
  assert.equal(revision, first.blobKey)
  assert.ok(read.content[0].text.includes(revision))
  await save(version, revision, "# Second")
  const update = { previous: id, base: version, markdown: "# Agent", note: "Edit" }
  assert.equal((await call(publish, { ...update, revision })).isError, true)
  assert.equal((await call(publish, update)).isError, true)
  const latest = (await call(readDrop, { id })).structuredContent
  assert.notEqual(latest.revision, revision)
  const result = await call(publish, { ...update, revision: latest.revision })
  assert.equal(result.structuredContent.version, 3)
})

test("edits without base apply to the text as grouped inline edits left it", async () => {
  const id = "3f1c7a520001"
  insertDrop(id)
  const save = (base, digest, text) =>
    createDocDrop(who, {
      filename: "plan.md",
      supersedes: id,
      bytes: new TextEncoder().encode(text),
      base,
      live: { documentId: `drafts/${id}/v1.md`, digest, editorCount: 1 },
    })
  const first = await save(1, `${id}.md`, "# First")
  await save(first.version, first.blobKey, "# Second")
  const next = await call(publish, { previous: id, edits: [{ find: "Second", replace: "Third" }], note: "Edit" })
  assert.equal(next.structuredContent.version, first.version + 1)
  assert.equal(await content(id), "# Third")
})

test("a title given by hand stays on the next version, and a title taken from the heading follows it", async () => {
  const title = (id) => sql.prepare("SELECT title FROM drops WHERE id = ?").get(id).title
  const first = { note: "First", lifetime: "review" }
  const card = (await call(publish, { ...first, markdown: "# Park both?\n\nOne", title: "Q-1 · Park both?" }))
    .structuredContent
  const edited = await call(publish, {
    previous: card.id,
    base: 1,
    edits: [{ find: "# Park both?", replace: "# Park one?" }],
    note: "x",
  })
  assert.equal(edited.structuredContent.version, 2)
  assert.equal(title(card.id), "Q-1 · Park both?")
  await call(publish, { previous: card.id, markdown: "# Park one?\n\nTwo", title: "Q-1 · Park one?", note: "x" })
  assert.equal(title(card.id), "Q-1 · Park one?")

  const doc = (await call(publish, { ...first, markdown: "# Plan\n\nOne" })).structuredContent
  await call(publish, { previous: doc.id, markdown: "# Roadmap\n\nOne", note: "x" })
  assert.equal(title(doc.id), "Roadmap")
})
