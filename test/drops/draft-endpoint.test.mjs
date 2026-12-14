import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { migrate, reset, state, who } from "../cost/harness.mjs"

const { default: draftsPost } = await import("../../server/api/drops/[id]/drafts.post.ts")
const { createDocDrop, findDrop, readText } = await import("../../server/utils/drops.ts")
const { blockKey } = await import("../../shared/draft-blocks.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "browser" }
})

function write(id, body) {
  const event = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/drafts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return draftsPost(event)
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
  assert.equal(await readText((await findDrop(first.id)).blobKey), body.replace("Old", "New"))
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
