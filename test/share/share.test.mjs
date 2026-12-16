import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { migrations } from "../../scripts/migrations.mjs"
import { sql, state, migrate, reset, who, insertDrop, event } from "../cost/harness.mjs"
state.liveEditing = true
const { createDocDrop, findDrop, listDrops, listFolders, listSharedWithMe, permissions, publishApp, toSummary } =
  await import("../../server/utils/drops.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { createFolder: makeFolder, requireFolder } = await import("../../server/utils/folders.ts")
const { closePublicLinks } = await import("../../server/utils/share.ts")
const { liveShare, shareBlock, SHARES } = await import("../../shared/share.ts")
// The states someone may pick for a drop: every one `shareBlock` lets through.
const sharesFor = (mode, days, drop) => SHARES.filter((share) => !shareBlock(share, mode, days, drop))
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: listFoldersTool } = await import("../../server/mcp/tools/list_folders.ts")
const { default: updateTool } = await import("../../server/mcp/tools/update_drop.ts")
const { default: createFolderTool } = await import("../../server/mcp/tools/create_folder.ts")
const { DAY_MS } = await import("../../shared/expiry.ts")
const { default: reportDrop } = await import("../../server/api/reports.post.ts")
const { default: moderateReport } = await import("../../server/api/admin/reports/[id].post.ts")

migrate()
const admin = { ...who, userId: "admin", name: "Ada", email: "ada@example.com", role: "admin", actorName: "Ada" }
const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }
const mateAgent = { ...mate, actorKind: "agent", actorName: "Claude Code" }
beforeEach(() => {
  reset()
  state.mode = "team"
  sql
    .prepare(
      "INSERT INTO user (id, name, email) VALUES ('admin', 'Ada', 'ada@example.com'), ('mate', 'Mate', 'mate@example.com')",
    )
    .run()
  state.who = mateAgent
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, listFoldersTool, updateTool, createFolderTool],
})
async function call(tool, input = {}) {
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
  const result = body.result
  return result.isError
    ? { isError: true, message: result.content.map((block) => block.text).join(" ") }
    : { ...result.structuredContent, text: result.content[0].text }
}
const doc = async (markdown, extra = {}) => {
  const published = await call(publish, {
    markdown,
    note: "Draft",
    ...(extra.folder ? {} : { lifetime: "review" }),
    ...extra,
  })
  assert.ok(!published.isError, published.message)
  return published
}
const teamFolder = (title, description, parent) =>
  makeFolder(admin, { title, note: description, team: true, folder: parent })

test("one share state resolves what it lets people do, and a closed public link falls back", () => {
  const now = Date.now()
  assert.equal(liveShare("public", now - 1, "team", now), "team", "a closed link is Team again on a team Drop")
  assert.equal(liveShare("public_comment", now - 1, "personal", now), "private", "and Only me on a personal one")
  assert.equal(liveShare("public", now + DAY_MS, "team", now), "public")
  assert.equal(liveShare("public", null, "personal", now), "public", "no date: open until changed")
  assert.equal(
    liveShare("team_edit", null, "personal", now),
    "private",
    "a team share reaches nobody on a personal Drop",
  )

  assert.deepEqual(sharesFor("personal", null, { kind: "markdown" }), [
    "private",
    "public",
    "public_comment",
    "public_edit",
  ])
  assert.deepEqual(
    sharesFor("team", 7, { kind: "html" }),
    ["private", "team", "public", "public_comment", "public_edit"],
    "editing together is for Markdown",
  )
  assert.deepEqual(
    sharesFor("team", 0, { kind: "folder", teamFolder: true }),
    ["team", "team_edit"],
    "a team folder is never private; 0 days turns public links off",
  )
  // The share dialog greys out every state the list leaves out and shows why.
  assert.equal(shareBlock("team", "personal", null, { kind: "markdown" }), "This Drop is personal, so it has no team.")
  assert.equal(
    shareBlock("team", "personal", null, { kind: "markdown" }, true),
    "Only drops in a team's folders share with a team.",
  )
  assert.equal(
    shareBlock("team_edit", "team", 7, { kind: "html" }),
    "Only Markdown docs and folders can be edited together.",
  )
  assert.equal(
    shareBlock("private", "team", 0, { kind: "folder", teamFolder: true }),
    "A team folder always reaches the team.",
  )
  assert.equal(shareBlock("public", "team", 0, { kind: "markdown" }), "Public links are off on this Drop.")

  const drop = (share) => ({ ownerId: "owner", share, shareReview: null, quarantinedAt: null })
  assert.deepEqual([permissions(drop("public"), null).view, permissions(drop("public"), null).comment], [true, false])
  assert.equal(permissions(drop("public"), mate).comment, true, "signed in, people comment on a public link")
  assert.equal(permissions(drop("public_comment"), null).comment, true, "guests comment on public_comment")
  assert.equal(permissions(drop("public_comment"), mate).edit, false)
  assert.equal(permissions(drop("team"), null).view, false, "a team share never reaches a guest")
  assert.deepEqual([permissions(drop("team"), mate).comment, permissions(drop("team"), mate).edit], [true, false])
  assert.equal(permissions(drop("team_edit"), mate).edit, true)
  assert.equal(permissions(drop("team_edit"), mateAgent).edit, false, "their agents don't edit")
  assert.deepEqual(
    [permissions(drop("public_edit"), null).comment, permissions(drop("public_edit"), null).edit],
    [true, false],
    "guests only comment on public_edit",
  )
  assert.equal(permissions(drop("public_edit"), mateAgent).edit, true, "signed in, people and their agents publish")
  assert.equal(shareBlock("public_edit", "team", 7, { kind: "folder" }), null)
  for (const kind of ["board", "site", "link"]) assert.ok(shareBlock("public_edit", "personal", null, { kind }))
  assert.equal(
    permissions({ ...drop("public"), shareReview: "pending" }, mate).view,
    true,
    "a public link waiting for review still reaches the team",
  )
  assert.equal(permissions({ ...drop("public"), shareReview: "pending" }, null).view, false)
  state.mode = "personal"
  assert.equal(
    permissions({ ...drop("public"), shareReview: "pending" }, mate).view,
    false,
    "and nobody on a personal Drop",
  )
})

test("a team drop opens by link and stays in the Team tab when the owner closes the link", async () => {
  const open = await doc("# Standup")
  assert.equal(open.share, "public")
  const guest = permissions(await findDrop(open.id), null)
  assert.ok(guest.view && !guest.comment && !guest.edit)
  assert.equal(permissions(await findDrop(open.id), who).comment, true)
  assert.equal((await listSharedWithMe(who))[0].id, open.id)
  await updateDrop(await findDrop(open.id), mate, { share: "team" })
  const next = await doc("# Standup v2", { previous: open.id, base: 1 })
  assert.equal(next.share, "team")
  assert.equal(permissions(await findDrop(next.id), null).view, false)
  assert.equal((await listSharedWithMe(who))[0].id, next.id)
  await updateDrop(await findDrop(next.id), mate, { share: "private" })
  assert.equal(permissions(await findDrop(next.id), who).view, false)
  assert.deepEqual(await listSharedWithMe(who), [])
  state.publicLinkDays = "0"
  assert.equal((await doc("# Internal")).share, "team")
})

test("a personal drop opens by link and stays out of strangers' lists", async () => {
  state.mode = "personal"
  const open = await doc("# Demo")
  assert.equal(open.share, "public")
  const guest = permissions(await findDrop(open.id), null)
  assert.ok(guest.view && !guest.comment && !guest.edit)
  assert.deepEqual(await listSharedWithMe(who), [], "a stranger cannot discover the link")
  await updateDrop(await findDrop(open.id), mate, { share: "private" })
  assert.equal(permissions(await findDrop(open.id), null).view, false)
  const diary = await doc("# Diary", { share: "private" })
  const next = await doc("# Diary v2", { previous: diary.id, base: 1 })
  assert.equal(next.share, "private")
  state.publicLinkDays = "2"
  const timed = await doc("# Preview")
  assert.ok(Math.abs(Date.parse(timed.publicUntil) - Date.now() - 2 * DAY_MS) < 60_000)
  state.publicLinkDays = "0"
  assert.equal((await doc("# No public links")).share, "private")
  const refused = await call(publish, { markdown: "# x", note: "x", lifetime: "review", share: "team" })
  assert.match(refused.message, /personal/)
})

test.each(["personal", "team"])("%s apps, links and files follow link approval on creation", async (mode) => {
  state.mode = mode
  state.shareApproval = true
  const files = { "index.html": "<title>Preview</title>" }
  const app = await publishApp(mate, { files })
  const file = await createDocDrop(mate, { filename: "table.csv", bytes: new TextEncoder().encode("a,b") })
  const link = await call(publish, { link: { url: "https://example.com" }, note: "Preview", lifetime: "review" })
  for (const { id } of [app, file, link]) {
    const row = await findDrop(id)
    assert.equal(row.share, "public")
    assert.equal(row.shareReview, "pending")
    assert.equal(permissions(row, null).view, false)
    assert.equal(permissions(row, who).view, mode === "team")
  }
  await updateDrop(await findDrop(app.id), mate, { share: "private" })
  await publishApp(mate, { id: app.id, files })
  assert.equal((await findDrop(app.id)).share, "private")
})

test("a public link on a team Drop closes after its days and the drop is Team again", async () => {
  const shared = await doc("# Launch post")
  const until = Date.parse(shared.publicUntil)
  assert.ok(Math.abs(until - (Date.now() + 7 * DAY_MS)) < 60_000, "7 days by default on a team Drop")
  sql.prepare("UPDATE drops SET public_until = ? WHERE id = ?").run(Date.now() - 1, shared.id)
  const closed = await findDrop(shared.id)
  assert.equal(closed.share, "team")
  assert.equal(permissions(closed, null).view, false)
  assert.equal(toSummary(closed).publicUntil, null)
  await closePublicLinks(new Date())
  assert.deepEqual(
    { ...sql.prepare("SELECT share, public_until FROM drops WHERE id = ?").get(shared.id) },
    { share: "team", public_until: null },
  )

  state.publicLinkDays = "0"
  assert.match(
    (await call(publish, { markdown: "# x", note: "x", lifetime: "review", share: "public" })).message,
    /Public links are off/,
  )
  state.mode = "personal"
  state.publicLinkDays = ""
  assert.equal(
    (await doc("# Open", { share: "public" })).publicUntil,
    undefined,
    "a personal Drop keeps links open until changed",
  )
})

test("a public link on a kept drop stays open, and follows the drop when its lifetime changes", async () => {
  const days = (row) => Math.round((row.public_until - Date.now()) / DAY_MS)
  const read = (id) => sql.prepare("SELECT share, public_until FROM drops WHERE id = ?").get(id)
  const kept = await doc("# Pull request screenshots", { share: "public", lifetime: "keep", keepReason: "PR 1" })
  assert.equal(kept.publicUntil, undefined)
  assert.equal(read(kept.id).public_until, null)

  await updateDrop(await findDrop(kept.id), state.who, { lifetime: "review" })
  assert.equal(days(read(kept.id)), 7, "leaving keep starts the window now")
  await updateDrop(await findDrop(kept.id), state.who, { lifetime: "keep", keepReason: "PR 1" })
  assert.equal(read(kept.id).public_until, null, "becoming kept clears it")
})

test("explicitly sharing an app or file during publish uses the folder's current lifetime", async () => {
  const folder = await makeFolder(mate, { title: "Evidence", lifetime: "keep" })
  const files = { "index.html": "<!doctype html><title>Evidence</title>" }
  const upload = { filename: "evidence.csv", bytes: new TextEncoder().encode("name,value\nsize,1") }
  const app = await publishApp(mate, { files, folder, share: "public" })
  const file = await createDocDrop(mate, { ...upload, folder, share: "public" })
  const read = (id) => sql.prepare("SELECT public_until FROM drops WHERE id = ?").get(id).public_until

  await updateDrop(await findDrop(folder.id), mate, { lifetime: "review" })
  assert.equal(read(app.id), null, "changing a folder does not rewrite child links")
  assert.equal(read(file.id), null)
  await publishApp(mate, { id: app.id, files })
  assert.equal(read(app.id), null, "publishing without a share change preserves the deadline")

  await publishApp(mate, { id: app.id, files, share: "public" })
  await createDocDrop(mate, { ...upload, supersedes: file.id, share: "public" })
  for (const id of [app.id, file.id]) assert.equal(Math.round((read(id) - Date.now()) / DAY_MS), 7)
})

test("moving a public drop across the keep boundary updates its own deadline", async () => {
  const folder = await makeFolder(mate, { title: "Review", lifetime: "review" })
  const kept = await makeFolder(mate, { title: "Evidence", lifetime: "keep" })
  const nested = await makeFolder(mate, { title: "Nested", folder: kept })
  const shared = await doc("# Pull request screenshots", { share: "public", lifetime: "keep", keepReason: "PR 1" })
  const read = () => sql.prepare("SELECT public_until FROM drops WHERE id = ?").get(shared.id).public_until
  const move = async (target) => updateDrop(await findDrop(shared.id), mate, { folder: target })

  await move(folder.id)
  const deadline = read()
  assert.equal(Math.round((deadline - Date.now()) / DAY_MS), 7, "moving into review starts the window")
  await move(null)
  assert.equal(read(), deadline, "moving out preserves the inherited lifetime and deadline")
  await move(nested.id)
  assert.equal(read(), null, "moving into a nested kept folder clears the deadline")
})

test("moving a drop preserves its expired public grant even when the source folder still grants access", async () => {
  const source = await makeFolder(mate, { title: "Review", lifetime: "review", share: "public" })
  const target = await makeFolder(mate, { title: "Evidence", lifetime: "keep", share: "private" })
  const shared = await doc("# Draft", { folder: source.id, share: "public" })
  const deadline = Date.now() - 1
  sql.prepare("UPDATE drops SET public_until = ? WHERE id = ?").run(deadline, shared.id)
  const before = await findDrop(shared.id)
  assert.equal(permissions(before, null).view, true, "only the source folder grants guest access")

  await updateDrop(before, mate, { folder: target.id })
  const moved = await findDrop(shared.id)
  assert.equal(moved.raw.publicUntil, deadline)
  assert.equal(permissions(moved, null).view, false)
  await updateDrop(moved, mate, { share: "public" })
  assert.equal(permissions(await findDrop(shared.id), null).view, true, "explicit sharing opens a new link")
})

test("changing a drop to keep without sharing leaves an expired public grant closed", async () => {
  const shared = await doc("# Draft", { share: "public" })
  const deadline = Date.now() - 1
  sql.prepare("UPDATE drops SET public_until = ? WHERE id = ?").run(deadline, shared.id)
  await updateDrop(await findDrop(shared.id), mate, { lifetime: "keep", keepReason: "PR evidence" })
  const kept = await findDrop(shared.id)
  assert.equal(kept.raw.publicUntil, deadline)
  assert.equal(permissions(kept, null).view, false)
})

test("the keep migration removes active deadlines without reopening closed links", async () => {
  const keptFolder = await makeFolder(mate, { title: "Evidence", lifetime: "review" })
  const reviewFolder = await makeFolder(mate, { title: "Review", lifetime: "keep" })
  const active = await doc("# Active", { folder: keptFolder.id, share: "public" })
  const review = await doc("# Review", { folder: reviewFolder.id, share: "public" })
  const closed = await doc("# Closed", { lifetime: "keep", keepReason: "PR evidence", share: "public" })
  await updateDrop(await findDrop(keptFolder.id), mate, { lifetime: "keep", keepReason: "PR evidence" })
  await updateDrop(await findDrop(reviewFolder.id), mate, { lifetime: "review" })
  const update = sql.prepare("UPDATE drops SET public_until = ? WHERE id = ?")
  const deadline = Date.now() - 1
  const future = Date.now() + DAY_MS
  update.run(future, active.id)
  update.run(future, review.id)
  update.run(deadline, closed.id)

  sql.exec(migrations().find(({ name }) => name === "0043_keep_public_links.sql").sql)
  assert.equal((await findDrop(active.id)).raw.publicUntil, null)
  assert.equal((await findDrop(review.id)).raw.publicUntil, future, "current folder lifetime controls the backfill")
  const kept = await findDrop(closed.id)
  assert.equal(kept.raw.publicUntil, deadline)
  assert.equal(permissions(kept, null).view, false)
})

test("a folder edit link lets signed-in people publish versions inside it until the owner revokes it", async () => {
  state.mode = "personal"
  const folder = await makeFolder(who, { title: "Review", share: "public_comment", lifetime: "review" })
  const inner = await makeFolder(who, { title: "Drafts", folder })
  const page = { filename: "index.html", bytes: new TextEncoder().encode("<title>Draft</title>") }
  const first = await createDocDrop(who, { ...page, folder: inner })
  assert.equal(permissions(await findDrop(first.id), mate).edit, false)

  await updateDrop(await findDrop(folder.id), who, { share: "public_edit" })
  const shared = await findDrop(first.id)
  assert.equal(shared.share, "public_edit")
  assert.equal(permissions(shared, null).comment, true)
  assert.equal(permissions(shared, null).edit, false)
  assert.equal(permissions(shared, mate).edit, true)
  assert.equal(permissions(shared, mate).manage, false)
  await assert.rejects(requireFolder(folder.id, mate), (error) => error.status === 404)
  const next = await createDocDrop(mateAgent, { ...page, supersedes: first.id, base: 1 })
  assert.equal(next.version, 2)
  assert.equal(next.ownerId, who.userId)

  const file = await createDocDrop(who, { filename: "report.csv", bytes: new TextEncoder().encode("a,b"), folder })
  assert.equal(permissions(await findDrop(file.id), mateAgent).edit, true)
  await updateDrop(await findDrop(folder.id), who, { share: "public_comment" })
  assert.equal(permissions(await findDrop(first.id), mateAgent).edit, false)
  assert.equal(permissions(await findDrop(file.id), mate).edit, false)
})

test("a folder edit link gives comment access to items that cannot be shared for editing", async () => {
  const folder = await makeFolder(who, { title: "Review", share: "public_edit", lifetime: "review" })
  assert.equal(permissions(folder, mateAgent).edit, false, "editing the contents does not grant folder edits")
  for (const kind of ["board", "site", "link"]) {
    insertDrop(kind, { kind, parent_id: folder.id, share: "private" })
    const child = await findDrop(kind)
    assert.equal(child.share, "public_comment")
    assert.equal(permissions(child, null).comment, true)
    assert.equal(permissions(child, mate).edit, false)
    assert.equal(permissions(child, mateAgent).edit, false)
  }
  insertDrop("screenshot", { kind: "image", parent_id: "site", share: "private" })
  const screenshot = await findDrop("screenshot")
  assert.equal(screenshot.share, "public_comment", "a screenshot inherits its site's permissions")
  assert.equal(permissions(screenshot, mateAgent).edit, false)
})

test("a folder edit link leaves real comment attachments readable but not editable", async () => {
  const { storeCommentFile } = await import("../../server/utils/comment-images.ts")
  const folder = await makeFolder(who, { title: "Review", share: "public_edit", lifetime: "review" })
  const markdown = await createDocDrop(who, {
    filename: "review.md",
    bytes: new TextEncoder().encode("# Review"),
    folder,
  })
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  )
  const attachmentId = await storeCommentFile(
    { name: "shot.png", size: bytes.byteLength, data: bytes },
    { kind: "drop", id: markdown.id },
    mate,
  )
  const image = await createDocDrop(who, { filename: "image.png", bytes, folder })
  const attachment = await findDrop(attachmentId)
  assert.equal(permissions(attachment, null).view, true)
  assert.equal(permissions(attachment, mate).edit, false)
  assert.equal(permissions(attachment, mateAgent).edit, false)
  assert.equal(permissions(await findDrop(image.id), mateAgent).edit, true)
})

test("a folder edit link allows Markdown publishing without granting access to the live draft", async () => {
  const { default: drafts } = await import("../../server/realtime/drafts.ts")
  const { draftPath } = await import("../../shared/draft-paths.ts")
  state.mode = "personal"
  const folder = await makeFolder(who, { title: "Review", share: "public_edit", lifetime: "review" })
  const file = (text) => ({ filename: "review.md", bytes: new TextEncoder().encode(text) })
  const markdown = await createDocDrop(who, { ...file("# Review"), folder })
  const canEditDraft = (viewer, drop = markdown) => {
    state.who = viewer
    return drafts.authorize({
      event: event("/draft-room"),
      documentId: draftPath(drop.id, drop.version),
      user: { id: viewer.userId },
    })
  }

  assert.equal(await canEditDraft(mate), false, "the inherited grant never opens a writable socket")
  assert.equal(await canEditDraft(who), true, "the owner still has live editing")
  const next = await createDocDrop(mate, { ...file("# Updated review"), supersedes: markdown.id, base: 1 })
  assert.equal(next.version, 2)

  const direct = await createDocDrop(who, { ...file("# Direct grant"), share: "public_edit", folder })
  assert.equal(await canEditDraft(mate, direct), true)
  await updateDrop(await findDrop(folder.id), who, { share: "public_comment" })
  assert.equal(await canEditDraft(mate, next), false)
  assert.equal(await canEditDraft(mate, direct), true, "downgrading the folder does not remove a separate grant")
  assert.equal(permissions(await findDrop(markdown.id), mate).edit, false)
})

test("anyone signed in with a public_edit link publishes the next version, and nothing the owner decides", async () => {
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('kiko', 'Kiko', 'kiko@example.com')").run()
  const kikoAgent = {
    ...who,
    userId: "kiko",
    name: "Kiko",
    email: "kiko@example.com",
    actorKind: "agent",
    actorName: "Claude Code",
  }
  const open = await doc("# Roadmap", { share: "public_edit" })
  const closed = await doc("# Diary", { share: "public" })
  state.who = kikoAgent
  const next = { markdown: "# Roadmap\n\nKiko's take", note: "Kiko's take", previous: open.id }
  assert.match((await call(publish, next)).message, /pass base/)
  assert.match(
    (await call(publish, { ...next, base: 1, share: "public" })).message,
    /Only the drop's owner changes share/,
  )
  assert.match(
    (await call(publish, { ...next, base: 1, label: { name: "Another project" } })).message,
    /Only the drop's owner changes label/,
  )
  const published = await call(publish, { ...next, base: 1 })
  assert.ok(!published.isError, published.message)
  assert.equal(published.id, open.id)
  assert.equal(published.version, 2)
  assert.equal((await findDrop(open.id)).ownerId, "mate", "the drop stays its owner's")
  assert.match(
    (await call(publish, { markdown: "# Mine", note: "x", previous: closed.id, base: 1 })).message,
    /Don't publish a copy/,
  )
})

test("shared document, file, and app writes preserve their owner and require the current base", async () => {
  const contents = (filename, source) => ({ filename, bytes: new TextEncoder().encode(source) })
  const markdown = contents("notes.md", "# Notes")
  const file = contents("data.csv", "name,count\none,1")
  const files = { "index.html": "<!doctype html><title>Example</title><p>Hello</p>" }
  const options = { share: "public_edit", slug: "original" }
  const notes = await createDocDrop(mate, { ...markdown, ...options })
  const upload = await createDocDrop(mate, { ...file, ...options })
  const app = await publishApp(mate, { files, ...options })
  const updates = [
    [notes, (extra) => createDocDrop(who, { ...markdown, supersedes: notes.id, ...extra })],
    [upload, (extra) => createDocDrop(who, { ...file, supersedes: upload.id, ...extra })],
    [app, (extra) => publishApp(who, { id: app.id, files, ...extra })],
  ]
  for (const [original, update] of updates) {
    await assert.rejects(update({}), (error) => error.status === 400)
    const next = await update({ base: 1 })
    assert.equal(next.version, 2)
    assert.equal(next.ownerId, mate.userId)
    assert.equal(next.slug, original.slug)
    await assert.rejects(update({ base: 1 }), (error) => error.status === 409)
  }
})

async function submitReport(target) {
  const request = new H3Event(
    new Request("https://drop.example/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, reason: "spam", details: "Unwanted content" }),
    }),
  )
  await reportDrop(request)
  return sql.prepare("SELECT * FROM abuse_reports WHERE target = ?").get(target)
}

function actOnReport(id, action) {
  const request = new H3Event(
    new Request(`https://drop.example/api/admin/reports/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    }),
  )
  request.context.params = { id }
  return moderateReport(request)
}

test("a report of an older version sanctions its publisher, never the drop owner by default", async () => {
  const input = { filename: "notes.md", bytes: new TextEncoder().encode("# Notes") }
  const drop = await createDocDrop(mate, { ...input, share: "public_edit" })
  await createDocDrop(who, { ...input, supersedes: drop.id, base: 1 })
  await createDocDrop(mate, { ...input, supersedes: drop.id, base: 2 })
  const report = await submitReport(`/d/${drop.id}?v=2`)
  assert.equal(report.owner_id, mate.userId)
  assert.equal(report.publisher_id, who.userId)
  const archived = await submitReport(`/f/${(await findDrop(drop.id)).blobKey}`)
  assert.equal(archived.publisher_id, mate.userId)
  sql.prepare("UPDATE abuse_reports SET publisher_id = NULL WHERE id = ?").run(archived.id)
  state.who = admin
  const banned = []
  state.auth = { api: { banUser: async ({ body }) => banned.push(body.userId) } }
  try {
    await actOnReport(report.id, "ban")
    await assert.rejects(actOnReport(archived.id, "ban"), (error) => error.status === 400)
    assert.deepEqual(banned, [who.userId])
    assert.equal((await findDrop(drop.id)).quarantinedAt, null)
  } finally {
    delete state.auth
  }
})

test("guests can report a replaced app version without attributing it to the new publisher", async () => {
  const files = { "index.html": "<!doctype html><title>Example</title><p>Hello</p>" }
  const app = await publishApp(mate, { files, share: "public_edit" })
  const target = `/d/${app.id}?v=${app.version}`
  const next = await publishApp(who, { id: app.id, files, base: app.version })
  state.who = null

  const report = await submitReport(target)
  assert.equal(report.target, target)
  assert.equal(report.drop_id, app.id)
  assert.equal(report.owner_id, mate.userId)
  assert.equal(report.publisher_id, null)
  assert.equal((await submitReport(`/d/${app.id}?v=${next.version}`)).publisher_id, who.userId)
  await assert.rejects(submitReport(`/d/${app.id}?v=${next.version + 1}`), (error) => error.status === 404)

  sql.prepare("UPDATE drops SET share = 'private' WHERE id = ?").run(app.id)
  await assert.rejects(submitReport(target), (error) => error.status === 404)

  state.who = admin
  await assert.rejects(actOnReport(report.id, "ban"), (error) => error.status === 400)
  await actOnReport(report.id, "quarantine")
  assert.ok((await findDrop(app.id)).quarantinedAt)
})

test("admins make team folders in the browser; everyone files drops in them, which stay theirs", async () => {
  await assert.rejects(makeFolder(mate, { title: "Mine", team: true }), (error) => error.status === 403)
  await assert.rejects(
    makeFolder({ ...admin, actorKind: "agent" }, { title: "Agent's", team: true }),
    (error) => error.status === 403,
  )
  const meetings = await teamFolder("Meetings", "Notes from calls. One doc per meeting, named YYYY-MM-DD-topic.")
  assert.equal(meetings.share, "team")
  assert.equal(meetings.lifetime, "keep", "the team's folders never expire")

  const listed = await call(listFoldersTool)
  assert.match(listed.text, /Meetings \(the team's\) id=.*\n {2}Notes from calls\. One doc per meeting/)
  assert.equal(listed.folders[0].description, "Notes from calls. One doc per meeting, named YYYY-MM-DD-topic.")

  const notes = await doc("# 2026-10-19 planning", { folder: meetings.id })
  const row = sql.prepare("SELECT owner_id, share FROM drops WHERE id = ?").get(notes.id)
  assert.equal(row.owner_id, "mate", "a drop in a team folder is its publisher's")
  assert.equal((await findDrop(notes.id)).lifetime, "keep")
  assert.equal(permissions(await findDrop(notes.id), { ...who, userId: "third", name: "Third" }).view, true)

  // Folders go in a team folder only as team folders an admin makes.
  assert.match((await call(createFolderTool, { title: "Sub", folder: meetings.id })).message, /Only admins add folders/)
  const sub = await teamFolder("Client calls", "Calls with clients.", await findDrop(meetings.id))
  assert.equal(sub.teamFolder, true)
  const personal = await makeFolder(mate, { title: "My notes", lifetime: "review" })
  await assert.rejects(
    updateDrop(await findDrop(personal.id), mate, { folder: meetings.id }),
    (error) => error.status === 403,
  )
  await assert.rejects(
    requireFolder(sub.id, mateAgent, undefined, await findDrop(meetings.id)),
    (error) => error.status === 400 || error.status === 403,
  )

  // The team's folders list for everyone, not as their maker's own.
  assert.deepEqual(
    (await listDrops(admin)).map((drop) => drop.title),
    [],
  )
  assert.deepEqual(
    (await listSharedWithMe(mate)).map((drop) => drop.title),
    ["Meetings"],
  )
  assert.deepEqual((await listFolders(mate)).map((drop) => drop.title).sort(), ["Client calls", "Meetings", "My notes"])
  const inside = await (await import("../../server/utils/drops.ts")).listFolder(await findDrop(meetings.id))
  assert.deepEqual(inside.map((drop) => drop.title).sort(), ["2026-10-19 planning", "Client calls"])
})

test("list_folders cuts descriptions short, and a query finds folders by title, path, or description with theirs whole", async () => {
  const long = (topic) =>
    `${topic}.${" Name each doc YYYY-MM-DD-topic and start it with a one-line summary.".repeat(6)}`
  const meetings = await teamFolder("Meetings", long("Notes from calls"))
  await teamFolder("Client calls", long("Calls with clients"), await findDrop(meetings.id))
  await teamFolder("Evidence", long("Before and after screenshots of a pull request"))
  for (const n of [1, 2, 3]) await teamFolder(`Archive ${n}`, long("Old work"))

  const all = await call(listFoldersTool)
  assert.equal(all.total, 6)
  assert.equal(all.folders.length, 6)
  for (const folder of all.folders) assert.ok(folder.description.length <= 160 && folder.description.endsWith("…"))
  for (const folder of all.folders) assert.ok(all.text.includes(`id=${folder.id} share=${folder.share}`))
  assert.ok(all.text.length < 6 * 280, `a short reply, got ${all.text.length} characters`)

  const byPath = await call(listFoldersTool, { query: "meetings" })
  assert.deepEqual(
    byPath.folders.map((folder) => folder.path),
    ["Meetings", "Meetings / Client calls"],
  )
  assert.equal(byPath.folders[0].description, long("Notes from calls"), "the whole description")
  assert.deepEqual(
    (await call(listFoldersTool, { query: "pull REQUEST" })).folders.map((folder) => folder.path),
    ["Evidence"],
  )

  const some = await call(listFoldersTool, { limit: 2 })
  assert.equal(some.folders.length, 2)
  assert.equal(some.total, 6)
  assert.match(some.text, /…and 4 more\. Pass query to narrow\.$/)
  assert.match(
    (await call(listFoldersTool, { query: "nothing-like-this" })).text,
    /^No folder matches "nothing-like-this"/,
  )
})

test("anyone on the team trashes what's in a team folder; only admins change the folder, and people describe it", async () => {
  const meetings = await teamFolder("Meetings", "Call notes.")
  const notes = await doc("# Retro", { folder: meetings.id })
  const third = { ...who, userId: "third", name: "Third", email: "third@example.com", actorName: "Third" }
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('third', 'Third', 'third@example.com')").run()

  state.who = { ...third, actorKind: "agent", actorName: "Codex" }
  assert.match(
    (await call(updateTool, { id: notes.id, trash: true })).message,
    /No drop/,
    "agents trash only what they may change",
  )
  assert.equal((await findDrop(notes.id)).trashedAt, null)
  await assert.rejects(
    updateDrop(await findDrop(notes.id), third, { title: "Mine now" }),
    (error) => error.status === 404,
  )
  await updateDrop(await findDrop(notes.id), third, { trashed: true })
  assert.ok((await findDrop(notes.id)).trashedAt, "a teammate moves it to its owner's Trash")
  assert.deepEqual(
    (await listDrops(mate, undefined, { trash: true })).map((drop) => drop.title),
    ["Retro"],
  )

  const folder = await findDrop(meetings.id)
  assert.equal(permissions(folder, mate).manage, false)
  assert.equal(permissions(folder, mate).trash, false)
  await assert.rejects(updateDrop(folder, mate, { description: "Mine" }), (error) => error.status === 404)
  await assert.rejects(
    updateDrop(folder, { ...admin, actorKind: "agent" }, { description: "Steered" }),
    (error) => error.status === 400,
  )
  assert.equal(
    (await updateDrop(folder, admin, { description: "Call notes, one per meeting." })).note,
    "Call notes, one per meeting.",
  )
  await assert.rejects(updateDrop(folder, admin, { share: "private" }), (error) => error.status === 400)
  await assert.rejects(updateDrop(folder, admin, { lifetime: "temporary" }), (error) => error.status === 400)

  // Your own folder's description is yours to write, and your agent's.
  const mine = await call(createFolderTool, {
    title: "Evidence",
    lifetime: "keep",
    keepReason: "PR evidence.",
    description: "Screenshots for pull requests.",
  })
  assert.equal(mine.description, "Screenshots for pull requests.")
  assert.equal(
    (await call(updateTool, { id: mine.id, description: "Before and after shots." })).description,
    "Before and after shots.",
  )
})
