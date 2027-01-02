import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { event, insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"

state.liveEditing = true
const { default: drafts } = await import("../../server/realtime/drafts.ts")
const { default: detail } = await import("../../server/api/drops/[id].get.ts")
const { default: openEditor } = await import("../../server/api/drops/[id]/edit.post.ts")
const { default: approve } = await import("../../server/api/drops/[id]/approval.put.ts")
const { createDocDrop, dropDetail, findDrop, findDropAt, readText, setApproval } =
  await import("../../server/utils/drops.ts")
const id = "3f1c7a520000"
const room = { documentId: `drafts/${id}/v1.md` }
const teammate = { ...who, userId: "teammate", actorName: "Teammate" }
const save = (ifDigest, body, actor = who) =>
  drafts.document.save(room, { body }, { ifDigest, user: { id: actor.userId }, editors: [{ id: actor.userId }] })
const source = async (version) => readText((await findDropAt(id, version)).blobKey)
const open = () => {
  const request = event(`/api/drops/${id}/edit`, "POST")
  request.context.params = { id }
  return openEditor(request)
}

const approveVersion = (version, revision) => {
  const request = event(`/api/drops/${id}/approval?v=${version}${revision ? `&revision=${revision}` : ""}`, "PUT")
  request.context.params = { id }
  return approve(request)
}

migrate()
beforeEach(() => {
  reset()
  state.who = who
  state.identities = { owner: who, teammate }
  insertDrop(id, { share: "public_edit" })
})

test("reconnect checks keep the shared room and permissions without downloading the document", async () => {
  const read = (suffix) => {
    const request = event(`/api/drops/${id}${suffix}`)
    request.context.params = { id }
    return detail(request)
  }
  await save((await drafts.document.load(room)).digest, "# Peer edit", teammate)
  const { content, html, ...rest } = await read("")
  assert.equal(content, "# Peer edit")
  assert.ok(html)
  assert.equal(rest.liveDocumentId, room.documentId)
  assert.deepEqual(await read("?omit=content,html"), rest)
  state.who = null
  const visitor = await read("?omit=content,html")
  assert.equal(visitor.canEdit, false)
  assert.equal(visitor.liveDocumentId, undefined)
})

test("typing publishes without leaving the room, retaining only the last text of a five-minute version", async () => {
  await state.blob.put(`${id}.md`, "---\nstatus: active\n---\n\n# Source")
  assert.deepEqual(await open(), { ...room, version: 1 })
  const seed = await drafts.document.load(room)
  assert.equal(seed.body, "# Source")
  const first = await save(seed.digest, "# One")
  const start = (await findDrop(id)).createdAt
  assert.deepEqual(await open(), { ...room, version: 2 })
  assert.equal(await drafts.authorize({ ...room, event: event("/"), user: who }), true)
  const second = await save(first.digest, "# Two")
  assert.notEqual(first.digest, second.digest)
  const head = await findDrop(id)
  assert.equal(head.createdAt, start)
  assert.equal((await dropDetail(head, who, "https://drop.example")).liveDocumentId, room.documentId)
  assert.equal((await dropDetail(head, null, "https://drop.example")).liveDocumentId, undefined)
  assert.deepEqual(await drafts.document.load(room), { ...second, body: "# Two" })
  assert.equal(await source(1), "---\nstatus: active\n---\n\n# Source")
  assert.equal(await source(2), "---\nstatus: active\n---\n\n# Two")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_versions").get().n, 1)
  assert.equal(sql.prepare("SELECT sum(writes) AS n FROM quota_reservations").get().n, 1)
  assert.equal(sql.prepare("SELECT blob_key FROM blob_cleanup").get().blob_key, first.digest)
  assert.deepEqual(await save(second.digest, "# Two"), second)
  await assert.rejects(save(first.digest, "# Stale"), /newer version/)
  sql.prepare("UPDATE drops SET created_at = ? WHERE id = ?").run(start - 300_000, id)
  const third = await save(second.digest, "# Three")
  assert.equal((await findDrop(id)).version, 3)
  assert.equal(await source(2), "---\nstatus: active\n---\n\n# Two")
  assert.deepEqual(await drafts.document.load(room), { ...third, body: "# Three" })
})

test("a change of author or an approval starts a version and an agent retires the old room", async () => {
  const first = await save((await drafts.document.load(room)).digest, "# Owner")
  const second = await save(first.digest, "# Teammate", teammate)
  assert.equal((await findDrop(id)).version, 3)
  assert.equal((await findDrop(id)).publisherId, teammate.userId)
  await setApproval(await findDrop(id), who, true)
  const third = await save(second.digest, "# After approval", teammate)
  assert.equal(await source(3), "# Teammate")
  await createDocDrop(
    { ...who, actorKind: "agent" },
    { filename: "plan.md", supersedes: id, base: 4, bytes: new TextEncoder().encode("# Agent") },
  )
  assert.equal(await drafts.authorize({ ...room, event: event("/"), user: who }), false)
  await assert.rejects(save(third.digest, "# Late typing"), /newer version/)
  assert.equal(await source(5), "# Agent")
  assert.deepEqual(await open(), { documentId: `drafts/${id}/v5.md`, version: 5 })
})

test("a shared save starts a version even when the previous author types last", async () => {
  const first = await save((await drafts.document.load(room)).digest, "# Owner")
  const user = { id: who.userId }
  const both = await drafts.document.save(
    room,
    { body: "# Together" },
    { ifDigest: first.digest, user, editors: [{ id: teammate.userId }, user] },
  )
  assert.equal((await findDrop(id)).version, 3)
  assert.equal(await source(2), "# Owner")
  await save(both.digest, "# Together again")
  assert.equal(await source(3), "# Together again")
})

test("opening a saved draft leaves it private until an authorized editor changes it", async () => {
  state.draft = "# Recovered"
  const seed = await drafts.document.load(room)
  assert.equal(seed.body, "# Recovered")
  assert.equal(await source(1), "# Source")
  sql.exec("UPDATE drops SET share = 'private'")
  await assert.rejects(save(seed.digest, "# Denied", teammate), /can't edit/)
  await assert.rejects(save(seed.digest, "::compare\n"), { status: 400 })
  assert.equal((await findDrop(id)).version, 1)
  await save(seed.digest, "# Fixed")
  assert.equal(await source(2), "# Fixed")
})

test("an approval made during a save protects the reviewed text, even before the next retry", async () => {
  const first = await save((await drafts.document.load(room)).digest, "# Reviewed")
  const put = state.blob.put
  const upload = vi.spyOn(state.blob, "put").mockImplementationOnce(async (...args) => {
    await setApproval(await findDrop(id), who, true)
    return put(...args)
  })
  try {
    await assert.rejects(save(first.digest, "# Changed"), { status: 409 })
    assert.equal(await source(2), "# Reviewed")
    await save(first.digest, "# Changed")
    assert.equal(await source(2), "# Reviewed")
    assert.equal(await source(3), "# Changed")
  } finally {
    upload.mockRestore()
  }
})

test("inline publishing makes only the editor images in the new text visible to readers", async () => {
  const used = `${crypto.randomUUID()}.png`
  const unused = `${crypto.randomUUID()}.png`
  for (const key of [used, unused]) insertDrop(key, { kind: "image", parent_id: id, blob_key: key, draft_image: 1 })
  const seed = await drafts.document.load(room)
  await save(seed.digest, `![Photo](/f/${used})`)
  assert.equal((await findDrop(used)).draftImage, false)
  assert.equal((await findDrop(unused)).draftImage, true)
})

test("a grouped save invalidates stale agent publications and approvals even with a matching version", async () => {
  const first = await save((await drafts.document.load(room)).digest, "# First")
  const shown = await findDrop(id)
  const read = await dropDetail(shown, who, "https://drop.example")
  await save(first.digest, "# Second")
  const publish = (revision) =>
    createDocDrop(
      { ...who, actorKind: "agent" },
      { filename: "plan.md", supersedes: id, base: read.version, revision, bytes: new TextEncoder().encode("# Agent") },
    )
  await assert.rejects(publish(), { status: 409 })
  await assert.rejects(approveVersion(read.version), { status: 409 })
  await assert.rejects(setApproval(shown, who, true), { status: 409 })
  await assert.rejects(publish(read.revision), { status: 409 })
  await assert.rejects(approveVersion(read.version, read.revision), { status: 409 })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_approvals").get().n, 0)
  assert.equal(await source(2), "# Second")
  const current = await dropDetail(await findDrop(id), who, "https://drop.example")
  assert.notEqual(current.revision, read.revision)
  assert.equal((await approveVersion(2, current.revision)).approval.version, 2)
  assert.equal((await publish(current.revision)).version, 3)
})

test("front matter pasted with a whole file replaces the document's once, then leaves the room", async () => {
  await state.blob.put(`${id}.md`, "---\nstatus: old\n---\n\n# Source")
  const fields = { "anchor:one": null, frontmatter: "---\t\nname: secretary\n--- \n" }
  const publish = (ifDigest, body, fields) =>
    drafts.document.save(room, { body, fields }, { ifDigest, user: { id: who.userId }, editors: [{ id: who.userId }] })
  const first = await publish((await drafts.document.load(room)).digest, "# Pasted", fields)
  assert.equal(await source(2), "---\t\nname: secretary\n--- \n\n# Pasted")
  assert.deepEqual(first.stored, { body: "# Pasted", fields: { "anchor:one": null } })
  await publish(first.digest, "# Edited", first.stored.fields)
  assert.equal(await source((await findDrop(id)).version), "---\t\nname: secretary\n--- \n\n# Edited")
})

test.each([
  "supersedes: |\n  previous\n  version",
  '"supersedes": previous',
  "'supersedes': previous",
  "supersedes : previous",
])("publishing removes %s and keeps surrounding properties and links", async (revision) => {
  const { digest } = await drafts.document.load(room)
  const url = "https://example.com/plan"
  const frontmatter = `---\ntitle: Plan\n${revision}\nresources: [${url}]\n---\n`
  await drafts.document.save(
    room,
    { body: "# Pasted", fields: { frontmatter } },
    { ifDigest: digest, user: { id: who.userId }, editors: [{ id: who.userId }] },
  )
  assert.equal(await source(2), `---\ntitle: Plan\nresources:\n  - ${url}\n---\n\n# Pasted`)
  assert.deepEqual((await findDrop(id)).resources, [{ url }])
})

test("pasted resources are validated before publication and merged with existing links", async () => {
  const { appendResources, saveResources } = await import("../../server/utils/resources.ts")
  const existing = { url: "https://example.com/old" }
  await saveResources({ id }, [existing])
  const { digest: ifDigest } = await drafts.document.load(room)
  const paste = (url, digest = ifDigest) =>
    drafts.document.save(
      room,
      { body: "# Pasted", fields: { frontmatter: `---\nresources:\n  - ${url}\n---\n` } },
      { ifDigest: digest, user: { id: who.userId }, editors: [{ id: who.userId }] },
    )
  await assert.rejects(paste("invalid"), /isn't a link/)
  const { digest } = await paste("https://example.com/new")
  assert.equal(await appendResources(id, [{ url: "https://example.com/stale" }], ifDigest), undefined)
  assert.deepEqual((await findDrop(id)).resources, [existing, { url: "https://example.com/new" }])
  const full = Array.from({ length: 8 }, (_, i) => ({ url: `https://example.com/${i}` }))
  await saveResources({ id }, full)
  await assert.rejects(paste("https://example.com/new", digest), /Couldn't add the pasted links/)
  await assert.rejects(paste("https://example.com/another", digest), /at most 8/)
  assert.equal((await findDrop(id)).blobKey, digest)
  assert.deepEqual((await findDrop(id)).resources, full)
})

async function textThread() {
  const { addThread } = await import("../../server/utils/comments.ts")
  return addThread(await findDrop(id), {
    fields: {
      kind: "text",
      selector: "article > p:nth-of-type(2)",
      quote: "Same",
      ox: 0,
      oy: 0,
      ow: 0,
      oh: 0,
      label: null,
      page: null,
      elementX: null,
      elementY: null,
    },
    body: "Which stop?",
    author: { id: who.userId, name: "Owner" },
  })
}

test("an unchanged paste rolls back links if comment positions fail to save", async () => {
  const thread = await textThread()
  const frontmatter = "---\nresources:\n  - https://example.com/new\n---\n"
  await state.blob.put(`${id}.md`, frontmatter + "\n# Source")
  const { body, digest } = await drafts.document.load(room)
  const paste = () =>
    drafts.document.save(
      room,
      { body, fields: { frontmatter, [`anchor:${thread.id}`]: "article > p" } },
      { ifDigest: digest, user: { id: who.userId }, editors: [{ id: who.userId }] },
    )
  const original = (await findDrop(id)).resources
  sql.exec(
    "CREATE TRIGGER fail_anchor BEFORE UPDATE ON vitehub_comment_threads BEGIN SELECT RAISE(ABORT, 'anchor failed'); END",
  )
  try {
    await assert.rejects(paste(), /anchor failed/)
    assert.deepEqual((await findDrop(id)).resources, original)
  } finally {
    sql.exec("DROP TRIGGER fail_anchor")
  }
  assert.equal((await paste()).digest, digest)
  assert.deepEqual((await findDrop(id)).resources, [{ url: "https://example.com/new" }])
})

test("live publication stores comment positions with each version, including the last save on leave", async () => {
  const { listComments, readerOf } = await import("../../server/utils/comments.ts")
  const thread = await textThread()
  const publish = (ifDigest, body, selector, actor) =>
    drafts.document.save(
      room,
      { body, fields: { [`anchor:${thread.id}`]: selector } },
      { reason: "leave", ifDigest, user: { id: actor.userId }, editors: [{ id: actor.userId }] },
    )
  const moved = "article > p:nth-of-type(3)"
  const first = await publish(
    (await drafts.document.load(room)).digest,
    "Same\n\nSame\n\nSame",
    { selector: moved, quoteContext: { prefix: "", suffix: " stop." } },
    who,
  )
  assert.equal((await listComments(await findDrop(id), readerOf(who)))[0].selector, moved)
  const unchanged = await publish(first.digest, "Same\n\nSame\n\nSame", null, who)
  assert.equal(unchanged.digest, first.digest)
  assert.equal((await listComments(await findDrop(id), readerOf(who)))[0].detached, true)
  const quoteContext = { prefix: "Earlier ", suffix: "." }
  await publish(first.digest, "Same\n\nSame\n\nSame", { selector: moved, quoteContext }, who)
  await publish(first.digest, "Same\n\nSame", null, teammate)
  const read = async (version) => (await listComments(await findDropAt(id, version), readerOf(who)))[0]
  assert.equal((await read(1)).selector, "article > p:nth-of-type(2)")
  assert.equal((await read(2)).selector, moved)
  assert.deepEqual((await read(2)).quoteContext, quoteContext)
  assert.equal((await read(3)).detached, true)
})
