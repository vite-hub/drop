import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { calls, migrate, reset, state, who } from "../cost/harness.mjs"

const { default: versionsPost } = await import("../../server/api/drops/[id]/versions.post.ts")
const { default: draftsPost } = await import("../../server/api/drops/[id]/drafts.post.ts")
const { createDocDrop, findDrop, readText } = await import("../../server/utils/drops.ts")
const { blockKey } = await import("../../shared/draft-blocks.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "browser" }
})

function write(id, body, route = "drafts") {
  const event = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return route === "drafts" ? draftsPost(event) : versionsPost(event)
}

const doc = (body) => createDocDrop(state.who, { filename: "trip.md", bytes: new TextEncoder().encode(body) })
const anchor = (text) => ({ kind: "block", key: blockKey(text), nth: 0, index: 0, count: 2 })

test("a draft written in the viewer publishes the next version with the notes under the clicked paragraph", async () => {
  const first = await doc("---\ntitle: Trip\n---\n# Trip\n\nWe leave Friday.\n")
  const saved = await write(first.id, {
    op: "add",
    base: 1,
    anchor: { ...anchor("We leave Friday."), index: 1 },
    notes: " Parking? ",
  })
  assert.equal(saved.version, 2)
  assert.equal(saved.draft, "d1")
  const latest = await findDrop(first.id)
  assert.equal(
    await readText(latest.blobKey),
    `---\ntitle: Trip\n---\n\n# Trip\n\nWe leave Friday.\n\n::draft{#d1 author="${who.name}"}\nParking?\n::\n`,
  )

  const edited = await write(first.id, { op: "edit", base: 2, id: "d1", notes: "Parking for two cars?" })
  assert.equal(edited.version, 3)
  assert.match(await readText((await findDrop(first.id)).blobKey), /\nParking for two cars\?\n::\n$/)
})

test("editing the first of two adjacent drafts preserves the reply and all following source", async () => {
  const body = "::draft{#d1}\nOld\n\n#reply\nKeep this.\n::\n::draft{#d2}\nKeep me.\n::\n# Next\n"
  const first = await doc(body)
  await write(first.id, { op: "edit", base: 1, id: "d1", notes: "New" })
  assert.equal(
    await readText((await findDrop(first.id)).blobKey),
    body.replace("Old", "New").replace("::draft{#d1}", "::draft{#d1 stale}"),
  )
})

test("a stale version, an agent, or a reader who can't edit can't write a draft", async () => {
  const first = await doc("One.\n\nTwo.\n")
  await assert.rejects(write(first.id, { op: "add", base: 2, anchor: anchor("One."), notes: "x" }), { status: 409 })
  state.who = { ...who, actorKind: "agent" }
  await assert.rejects(write(first.id, { op: "add", base: 1, anchor: anchor("One."), notes: "x" }), { status: 404 })
  state.who = { ...who, actorKind: "browser" }
  await assert.rejects(
    write(first.id, { op: "add", base: 1, anchor: { ...anchor("Missing."), count: 5 }, notes: "x" }),
    {
      status: 409,
    },
  )
  assert.equal((await findDrop(first.id)).version, 1)
})

test("the reply is edited, used or deleted from the viewer, each as the next version", async () => {
  const body =
    'Intro.\n\n::draft{#d1 agent="Claude"}\nNotes.\n\n#reply\nThe reply.\n::\n\n::draft{#d2}\nMore notes.\n::\n\nEnd.\n'
  const first = await doc(body)
  const text = async () => readText((await findDrop(first.id)).blobKey)

  const replied = await write(first.id, { op: "reply", base: 1, id: "d1", text: "The reply, *edited*." })
  assert.equal(replied.version, 2)
  assert.equal(replied.note, "Changed the reply to draft #d1")
  assert.match(
    await text(),
    new RegExp(
      `::draft\\{#d1 agent="Claude" edited="${who.name}"\\}\\nNotes\\.\\n\\n#reply\\nThe reply, \\*edited\\*\\.\\n::`,
    ),
  )

  const used = await write(first.id, { op: "use", base: 2, id: "d1", from: "reply" })
  assert.equal(used.note, "Put the reply to draft #d1 in the doc")
  assert.equal(await text(), "Intro.\n\nThe reply, *edited*.\n\n::draft{#d2}\nMore notes.\n::\n\nEnd.\n")

  const deleted = await write(first.id, { op: "delete", base: 3, id: "d2" })
  assert.equal(deleted.version, 4)
  assert.equal(deleted.note, "Deleted draft #d2")
  assert.equal(await text(), "Intro.\n\nThe reply, *edited*.\n\nEnd.\n")

  await assert.rejects(write(first.id, { op: "delete", base: 4, id: "d2" }), { status: 409 })
  await assert.rejects(write(first.id, { op: "use", base: 3, id: "d1", from: "notes" }), { status: 409 })
})

test("a grouped edit invalidates draft restores and unchanged saves before content is read", async () => {
  const first = await doc("# Trip")
  const save = (drop, text) =>
    createDocDrop(state.who, {
      filename: "trip.md",
      supersedes: first.id,
      bytes: new TextEncoder().encode(text),
      base: drop.version,
      live: { documentId: `drafts/${first.id}/v1.md`, digest: drop.blobKey, editorCount: 1 },
    })
  const seen = await save(first, "# Earlier")
  const text = "::draft{#d1}\nNew\n::\n"
  const latest = await save(seen, text)
  assert.equal(latest.version, 2)
  const stale = { base: 2, revision: seen.blobKey }
  const reads = calls.get
  const status = (request) =>
    request.then(
      () => 200,
      (error) => error.status,
    )
  state.draft = "# Trip"
  const restore = await status(write(first.id, { ...stale, force: true, version: 1 }, "versions"))
  assert.equal(state.draft, "# Trip")
  state.draft = text
  const unchanged = await status(write(first.id, { ...stale, version: 2 }, "versions"))
  state.draft = null
  const edit = { ...stale, op: "edit", id: "d1", notes: "New" }
  const notes = await status(write(first.id, edit))
  assert.deepEqual(
    { restore, unchanged, notes, reads: calls.get - reads },
    { restore: 409, unchanged: 409, notes: 409, reads: 0 },
  )
  assert.equal((await findDrop(first.id)).blobKey, latest.blobKey)
  assert.equal(await readText(latest.blobKey), text)
  assert.equal((await write(first.id, { ...edit, revision: latest.blobKey })).unchanged, true)
})
