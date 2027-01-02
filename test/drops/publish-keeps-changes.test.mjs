import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { createDocDrop, findDrop, publishApp, toSummary } = await import("../../server/utils/drops.ts")

const { put } = state.blob
migrate()
beforeEach(() => {
  reset()
  state.blob.put = put
  state.who = who
  insertDrop("box", { kind: "folder", blob_key: null, share: "private" })
})

const doc = (text, extra) =>
  createDocDrop(who, { filename: "plan.md", bytes: new TextEncoder().encode(text), ...extra })
const kinds = {
  doc: {
    first: () => doc("# Plan\n\nOne"),
    next: (id) => doc("# New plan\n\nTwo", { supersedes: id }),
  },
  app: {
    first: () => publishApp(who, { files: { "index.html": "<p>One</p>" }, name: "Plan" }),
    next: (id) => publishApp(who, { id, files: { "index.html": "<p>Two</p>" } }),
  },
}
const changes = {
  title: [{ title: "Mine" }, { title: "Mine" }],
  address: [{ slug: "mine" }, { slug: "mine" }],
  folder: [{ folder: "box" }, { parent_id: "box" }],
  lifetime: [{ lifetime: "temporary" }, { lifetime: "temporary" }],
  sharing: [{ share: "public_comment" }, { share: "public_comment" }],
}

for (const [kind, { first, next }] of Object.entries(kinds))
  for (const [name, [change, kept]] of Object.entries(changes))
    test(`a publish keeps what changed while it was saving: the ${name} of ${kind === "app" ? "an app" : "a doc"}`, async () => {
      const { id } = await first()
      if (name === "address") sql.prepare("UPDATE drops SET slug = NULL WHERE id = ?").run(id)
      state.blob.put = async (...args) => {
        state.blob.put = put
        await updateDrop(await findDrop(id), who, change)
        return put(...args)
      }
      const saved = await next(id)
      for (const [key, value] of Object.entries(kept))
        assert.equal(saved[key === "parent_id" ? "parentId" : key], value)
      const row = sql.prepare("SELECT * FROM drops WHERE id = ?").get(id)
      assert.equal(row.version, 2)
      assert.deepEqual(Object.fromEntries(Object.keys(kept).map((key) => [key, row[key]])), kept)
    })
test("a publish takes the title from its new heading when nobody renamed the doc", async () => {
  const { id } = await kinds.doc.first()
  await kinds.doc.next(id)
  assert.equal(sql.prepare("SELECT title FROM drops WHERE id = ?").get(id).title, "New plan")
})

test("the link of a doc started in the app follows its heading as someone types it", async () => {
  const { id } = await doc("", { filename: "untitled.md", title: "Untitled doc" })
  const link = async () => toSummary(await findDrop(id)).slug
  assert.equal(await link(), "untitled-doc")
  await updateDrop(await findDrop(id), who, { folder: "box" })
  for (const [text, slug] of [
    ["# Max", "max"],
    ["# Maxi's secretary\n\nHi", "maxi-s-secretary"],
  ]) {
    const { version, blobKey } = await findDrop(id)
    const live = { documentId: `${id}/1`, digest: blobKey, editorCount: 1 }
    await doc(text, { filename: "untitled.md", supersedes: id, base: version, live })
    assert.equal(await link(), slug)
    if (slug === "max") {
      await doc(text, { supersedes: id })
      await updateDrop(await findDrop(id), who, { folder: null })
    }
  }
})

test("a board started in the app takes its link from the name it gets, even after a save", async () => {
  const board = (extra) =>
    createDocDrop(who, {
      filename: "board.excalidraw",
      bytes: new TextEncoder().encode('{"type":"excalidraw","elements":[]}'),
      ...extra,
    })
  const { id } = await board({ title: "Untitled board" })
  await board({ supersedes: id })
  assert.equal((await updateDrop(await findDrop(id), who, { title: "Launch map" })).slug, "launch-map")
})

test("publishing an app keeps an approval made during upload", async () => {
  const { id } = await kinds.app.first()
  sql.prepare("UPDATE drops SET share = 'public', share_review = 'pending' WHERE id = ?").run(id)
  state.blob.put = async (...args) => {
    state.blob.put = put
    sql.prepare("UPDATE drops SET share_review = NULL WHERE id = ?").run(id)
    return put(...args)
  }
  const saved = await kinds.app.next(id)
  assert.equal(sql.prepare("SELECT share_review FROM drops WHERE id = ?").get(id).share_review, null)
  assert.equal(saved.shareReview, null)
})

test("a title-derived link stays unique after moving, renaming and publishing", async () => {
  insertDrop("legacy", { parent_id: "box", title: "Notes", slug: null })
  const { id } = await doc("", { title: "Untitled doc" })
  const change = async (body) => (await updateDrop(await findDrop(id), who, body)).slug
  await change({ title: "Notes" })
  assert.equal(await change({ folder: "box" }), "notes-2")
  assert.equal(await change({ title: "Plan" }), "plan")
  assert.equal(await change({ title: "Notes" }), "notes-2")
  await doc("# Notes", { supersedes: id, title: "Notes" })
  assert.equal((await findDrop(id)).slug, "notes-2")
  assert.equal(await change({ slug: "chosen" }), "chosen")
  assert.equal(await change({ title: "Other" }), "chosen")
})

test("a link chosen while a rename or a move is being saved stays", async () => {
  const { id } = await doc("", { title: "Untitled doc" })
  const before = await findDrop(id)
  await updateDrop(before, who, { slug: "chosen" })
  assert.equal((await updateDrop(before, who, { title: "Plan" })).slug, "chosen")
  assert.equal((await updateDrop(before, who, { folder: "box" })).slug, "chosen")
  assert.equal((await updateDrop(await findDrop(id), who, { title: "Other" })).slug, "chosen")
})
