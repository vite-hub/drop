import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { installComments } from "vite-hub/comments/server"
import { migrate, reset, sql, state, threads, who } from "../cost/harness.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: acceptSuggestion } = await import("../../server/api/comments/[id]/accept.post.ts")
const { default: undoSuggestion } = await import("../../server/api/comments/[id]/accept.delete.ts")
const { createDocDrop, deleteDrop, findDrop, readText } = await import("../../server/utils/drops.ts")
// Load the Markdown renderer before createDocDrop reserves a label in the first timed test.
await import("../../server/utils/markdown-document.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "browser" }
})

function post(path, id, body) {
  const event = new H3Event(
    new Request(`https://drop.example/api/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return event
}

const accept = (id) => acceptSuggestion(post(`comments/${id}/accept`, id))
const undo = (id) => undoSuggestion(post(`comments/${id}/accept`, id))

async function suggestion(body = "Count twelve pigeons.", replacement = "fifteen", quote = "twelve") {
  const doc = await createDocDrop(state.who, {
    filename: "plan.md",
    bytes: new TextEncoder().encode(body),
  })
  const comment = await commentsPost(
    post(`drops/${doc.id}/comments`, doc.id, {
      kind: "text",
      selector: "p",
      ox: 0,
      oy: 0,
      quote,
      suggestion: replacement,
      label: 'p "Count twelve pigeons."',
    }),
  )
  return { doc, comment }
}

/** The trigger's failure, as the Comments store throws it: Drizzle wraps the database error in its own. */
const outage = (error) => (error.cause ?? error).message === "Comments unavailable"

for (const replacement of ["fifteen", ""]) {
  test(`acceptance retries only resolution after publication and a Comments outage (${JSON.stringify(replacement)})`, async () => {
    const { doc, comment } = await suggestion(undefined, replacement)
    sql.exec(`CREATE TRIGGER fail_suggestion_resolution BEFORE UPDATE ON vitehub_comment_threads
      WHEN NEW.status = 'resolved' BEGIN SELECT RAISE(ABORT, 'Comments unavailable'); END`)
    try {
      await assert.rejects(accept(comment.id), outage)
      assert.equal((await findDrop(doc.id)).version, 2, "publication committed before resolution failed")
      assert.equal(threads()[0].status, "open")
      assert.equal(
        sql.prepare("SELECT version FROM suggestion_acceptances WHERE thread_id = ?").get(comment.id).version,
        2,
      )
    } finally {
      sql.exec("DROP TRIGGER fail_suggestion_resolution")
    }
    // A process restart and a later ordinary edit must not lose which suggestion already published.
    installComments(comments, { database: state.db })
    await createDocDrop(state.who, {
      filename: doc.filename,
      bytes: new TextEncoder().encode("A later edit."),
      supersedes: doc.id,
    })
    const retried = await accept(comment.id)
    assert.equal(retried.version, 3, "retry must not publish another version")
    assert.equal(await readText((await findDrop(doc.id)).blobKey), "A later edit.")
    assert.equal(threads()[0].status, "resolved")
    assert.equal(threads()[0].resolved_by, JSON.stringify({ id: who.userId, name: who.name }))
  })
}

test("retry after a resolution outage does not reapply a quote that still occurs elsewhere", async () => {
  const { doc, comment } = await suggestion("Count twelve pigeons.\n\nThe roof holds twelve.")
  sql.exec(`CREATE TRIGGER fail_suggestion_resolution BEFORE UPDATE ON vitehub_comment_threads
    WHEN NEW.status = 'resolved' BEGIN SELECT RAISE(ABORT, 'Comments unavailable'); END`)
  try {
    await assert.rejects(accept(comment.id))
  } finally {
    sql.exec("DROP TRIGGER fail_suggestion_resolution")
  }
  state.who = { ...who, userId: "someone-else", actorKind: "browser" }
  await assert.rejects(accept(comment.id), { status: 404 }, "a receipt does not bypass edit permission")
  state.who = { ...who, actorKind: "browser" }
  assert.equal((await accept(comment.id)).version, 2)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count fifteen pigeons.\n\nThe roof holds twelve.")
  assert.equal(threads()[0].status, "resolved")
  await deleteDrop(await findDrop(doc.id))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM suggestion_acceptances").get().n, 0)
})

test("a reply during suggestion publication keeps the thread open without losing the new version", async () => {
  const { doc, comment } = await suggestion()
  state.holdWrites = async () => {
    delete state.holdWrites
    const [error] = await comments.reply(comment.id, { author: { id: who.userId }, body: "Check the total too" })
    assert.equal(error, undefined)
  }
  const accepted = await accept(comment.id)
  assert.equal(accepted.version, 2)
  assert.equal(accepted.resolved, false)
  assert.equal((await findDrop(doc.id)).version, 2)
  assert.equal(threads()[0].status, "open")
  assert.equal(threads()[0].messages.at(-1).body, "Check the total too")
  await assert.rejects(accept(comment.id), { status: 409 }, "a receipt cannot close a reply added during publication")
  assert.equal(threads()[0].status, "open")
  assert.equal((await undo(comment.id)).version, 3)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count twelve pigeons.")
  assert.equal(threads()[0].status, "open")
  assert.equal(threads()[0].messages.at(-1).body, "Check the total too")
})

test("failure to record acceptance rolls back the published version and allows a clean retry", async () => {
  const { doc, comment } = await suggestion()
  sql.exec(`CREATE TRIGGER fail_acceptance_receipt BEFORE INSERT ON suggestion_acceptances
    BEGIN SELECT RAISE(ABORT, 'Receipt unavailable'); END`)
  try {
    await assert.rejects(accept(comment.id))
    assert.equal((await findDrop(doc.id)).version, 1)
    assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count twelve pigeons.")
    assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_versions").get().n, 0)
    assert.equal(sql.prepare("SELECT count(*) AS n FROM suggestion_acceptances").get().n, 0)
    assert.equal(threads()[0].status, "open")
  } finally {
    sql.exec("DROP TRIGGER fail_acceptance_receipt")
  }
  assert.equal((await accept(comment.id)).version, 2)
  assert.equal(threads()[0].status, "resolved")
})

test("concurrent acceptance requests cannot publish the same suggestion twice", async () => {
  const { doc, comment } = await suggestion()
  const attempts = await Promise.allSettled([accept(comment.id), accept(comment.id)])
  assert.ok(attempts.some((attempt) => attempt.status === "fulfilled"))
  assert.equal((await findDrop(doc.id)).version, 2)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM suggestion_acceptances").get().n, 1)
  assert.equal(threads()[0].status, "resolved")
})

test("undo retries only reopening after publication and a Comments outage, then allows acceptance again", async () => {
  const { doc, comment } = await suggestion()
  await accept(comment.id)
  sql.exec(`CREATE TRIGGER fail_suggestion_reopening BEFORE UPDATE ON vitehub_comment_threads
    WHEN NEW.status = 'open' BEGIN SELECT RAISE(ABORT, 'Comments unavailable'); END`)
  try {
    await assert.rejects(undo(comment.id), outage)
    assert.equal((await findDrop(doc.id)).version, 3)
    assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count twelve pigeons.")
    assert.equal(threads()[0].status, "resolved")
    assert.equal(
      sql.prepare("SELECT undone_version FROM suggestion_acceptances WHERE thread_id = ?").get(comment.id)
        .undone_version,
      3,
    )
  } finally {
    sql.exec("DROP TRIGGER fail_suggestion_reopening")
  }
  installComments(comments, { database: state.db })
  await createDocDrop(state.who, {
    filename: doc.filename,
    bytes: new TextEncoder().encode("Count twelve pigeons.\n\nA later edit."),
    supersedes: doc.id,
  })
  state.who = { ...who, userId: "someone-else", actorKind: "browser" }
  await assert.rejects(undo(comment.id), { status: 404 })
  state.who = { ...who, actorKind: "browser" }
  assert.equal((await undo(comment.id)).version, 4, "retry must not publish the reversal twice")
  assert.equal(threads()[0].status, "open")
  assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count twelve pigeons.\n\nA later edit.")
  assert.equal((await accept(comment.id)).version, 5)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count fifteen pigeons.\n\nA later edit.")
  assert.equal(threads()[0].status, "resolved")
  assert.equal(sql.prepare("SELECT undone_version FROM suggestion_acceptances").get().undone_version, null)
})

test("failure to record undo rolls back its version and allows a clean retry", async () => {
  const { doc, comment } = await suggestion()
  await accept(comment.id)
  sql.exec(`CREATE TRIGGER fail_undo_receipt BEFORE UPDATE ON suggestion_acceptances
    BEGIN SELECT RAISE(ABORT, 'Receipt unavailable'); END`)
  try {
    await assert.rejects(undo(comment.id))
    assert.equal((await findDrop(doc.id)).version, 2)
    assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count fifteen pigeons.")
    assert.equal(sql.prepare("SELECT undone_version FROM suggestion_acceptances").get().undone_version, null)
    assert.equal(threads()[0].status, "resolved")
  } finally {
    sql.exec("DROP TRIGGER fail_undo_receipt")
  }
  assert.equal((await undo(comment.id)).version, 3)
  assert.equal(threads()[0].status, "open")
})

test("concurrent undo requests cannot publish the reversal twice", async () => {
  const { doc, comment } = await suggestion()
  await accept(comment.id)
  const attempts = await Promise.allSettled([undo(comment.id), undo(comment.id)])
  assert.ok(attempts.some((attempt) => attempt.status === "fulfilled"))
  assert.equal((await findDrop(doc.id)).version, 3)
  assert.equal(sql.prepare("SELECT undone_version FROM suggestion_acceptances").get().undone_version, 3)
  assert.equal(threads()[0].status, "open")
})

test("a detached suggestion cannot replace the remaining identical quote", async () => {
  const { doc, comment } = await suggestion()
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', null) WHERE id = ?`)
    .run(comment.id)
  await assert.rejects(accept(comment.id), (error) => error.status === 409)
  assert.equal((await findDrop(doc.id)).version, 1)
})

test("a mapped suggestion cannot change another paragraph when formatting splits the quote", async () => {
  const { doc, comment } = await suggestion("Count **twe**lve pigeons.\n\nCount twelve pigeons.")
  sql
    .prepare(
      `UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', 'article > p:nth-of-type(1)') WHERE id = ?`,
    )
    .run(comment.id)
  await assert.rejects(accept(comment.id), (error) => error.status === 409)
  assert.equal((await findDrop(doc.id)).version, 1)
})

test("a mapped suggestion can change the verified paragraph", async () => {
  const { doc, comment } = await suggestion()
  sql
    .prepare(
      `UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', 'article > p') WHERE id = ?`,
    )
    .run(comment.id)
  await accept(comment.id)
  assert.equal((await findDrop(doc.id)).version, 2)
})

test.each([
  ["article > p:nth-of-type(1)", "Count twelve pigeons.\n\nThe roof holds twelve."],
  ["article > ul > li", "- Count twelve pigeons."],
  ["article > ul > li > p", "- Count twelve pigeons."],
  ["article > blockquote > p", "> Count twelve pigeons."],
])("a mapped suggestion uses the intended source span for %s", async (selector, body) => {
  const { doc, comment } = await suggestion(body)
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', ?) WHERE id = ?`)
    .run(selector, comment.id)
  await accept(comment.id)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), body.replace("twelve", "fifteen"))
})

test("a later publication cannot reuse a mapped ordinal among identical paragraphs", async () => {
  const line = "Count twelve pigeons."
  const { doc, comment } = await suggestion([line, line, line].join("\n\n"))
  sql
    .prepare(
      `UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', 'article > p:nth-of-type(2)') WHERE id = ?`,
    )
    .run(comment.id)
  await createDocDrop(state.who, {
    filename: doc.filename,
    bytes: new TextEncoder().encode([line, line].join("\n\n")),
    supersedes: doc.id,
  })
  await assert.rejects(accept(comment.id), (error) => error.status === 409)
  assert.equal((await findDrop(doc.id)).version, 2)
})

test("an article-scoped suggestion can span two paragraphs", async () => {
  const { doc, comment } = await suggestion("Count twelve.\n\nThen stop.", "fifteen and", "twelve. Then")
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', 'article') WHERE id = ?`)
    .run(comment.id)
  await accept(comment.id)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), "Count fifteen and stop.")
})

test.each([
  ["The roof holds twelve.", false],
  ["Count twelve pigeons.", true],
])("an inherited suggestion checks its original context before changing %s", async (remaining, matches) => {
  const { doc, comment } = await suggestion("Count twelve pigeons.\n\nThe roof holds twelve.")
  const anchor = { selector: "article > p:nth-of-type(1)", quoteContext: { prefix: "Count ", suffix: " pigeons." } }
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', ?) WHERE id = ?`)
    .run(JSON.stringify(anchor), comment.id)
  await createDocDrop(state.who, {
    filename: doc.filename,
    bytes: new TextEncoder().encode(remaining),
    supersedes: doc.id,
  })
  const { listComments, readerOf } = await import("../../server/utils/comments.ts")
  const [inherited] = await listComments(await findDrop(doc.id), readerOf(state.who))
  assert.equal(inherited.inheritedAnchor, true)
  assert.equal(inherited.selector, "article")
  if (matches) await accept(comment.id)
  else await assert.rejects(accept(comment.id), (error) => error.status === 409)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), matches ? "Count fifteen pigeons." : remaining)
})

test.each([
  ["Count twelve pigeons.", "article > p", "Count twelve pigeons."],
  ["Count twelve pigeons.\n\nCount twelve pigeons.", "article > p:nth-of-type(2)", "twelve"],
])("undo restores the mapped target for %s", async (body, selector, quote) => {
  const { doc, comment } = await suggestion(body, "fifteen", quote)
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', ?) WHERE id = ?`)
    .run(selector, comment.id)
  await accept(comment.id)
  const changed = await readText((await findDrop(doc.id)).blobKey)
  await undo(comment.id)
  await accept(comment.id)
  assert.equal(await readText((await findDrop(doc.id)).blobKey), changed)
})

test.each([1, 2])("an inherited whole paragraph must have been unique (%i original copies)", async (copies) => {
  const quote = "Count twelve pigeons."
  const { doc, comment } = await suggestion(Array(copies).fill(quote).join("\n\n"), "Done.", quote)
  const anchor = { selector: "article > p:nth-of-type(1)", quoteContext: { prefix: "", suffix: "" } }
  sql
    .prepare(`UPDATE vitehub_comment_threads SET metadata = json_set(metadata, '$."anchor:1"', ?) WHERE id = ?`)
    .run(JSON.stringify(anchor), comment.id)
  await createDocDrop(state.who, {
    filename: doc.filename,
    bytes: new TextEncoder().encode("Edited elsewhere.\n\n" + quote),
    supersedes: doc.id,
  })
  if (copies === 1) {
    await accept(comment.id)
    assert.equal(await readText((await findDrop(doc.id)).blobKey), "Edited elsewhere.\n\nDone.")
  } else await assert.rejects(accept(comment.id), (error) => error.status === 409)
})
