import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { mcpClient, toolResult } from "../mcp/client.mjs"
import { migrations } from "../../scripts/migrations.mjs"
import { sql, state, migrate, reset, who, insertDrop, event, planOf, queries } from "../cost/harness.mjs"
state.liveEditing = true
const { createDocDrop, findDrop, listDrops, listFolders, listSharedWithMe, permissions, publishApp } =
  await import("../../server/utils/drops.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { createFolder: makeFolder, requireFolder } = await import("../../server/utils/folders.ts")
const { liveShare, shareBlock, SHARES } = await import("../../shared/share.ts")
// The states someone may pick for a drop: every one `shareBlock` lets through.
const sharesFor = (mode, publicLinks, drop) => SHARES.filter((share) => !shareBlock(share, mode, publicLinks, drop))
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

const rpc = mcpClient([publish, listFoldersTool, updateTool, createFolderTool])
async function call(tool, input = {}) {
  return toolResult(await rpc(tool, input))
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

test("one share state resolves what it lets people do", () => {
  assert.equal(liveShare("public", "personal"), "public")
  assert.equal(liveShare("team_edit", "personal"), "private", "a team share reaches nobody on a personal Drop")

  assert.deepEqual(sharesFor("personal", true, { kind: "markdown" }), [
    "private",
    "public",
    "public_comment",
    "public_edit",
  ])
  assert.deepEqual(
    sharesFor("team", true, { kind: "html" }),
    ["private", "team", "public", "public_comment", "public_edit"],
    "editing together is for Markdown",
  )
  assert.deepEqual(
    sharesFor("team", false, { kind: "folder", teamFolder: true }),
    ["team", "team_edit"],
    "a team folder is never private, and public links can be off",
  )
  // The share dialog greys out every state the list leaves out and shows why.
  assert.equal(shareBlock("team", "personal", true, { kind: "markdown" }), "Teams aren't enabled on this Drop.")
  assert.equal(
    shareBlock("team", "personal", true, { kind: "markdown" }, true),
    "Move this drop to a team folder to share with a team.",
  )
  assert.equal(
    shareBlock("team_edit", "team", true, { kind: "html" }),
    "Only Markdown docs and folders support collaborative editing.",
  )
  assert.equal(
    shareBlock("private", "team", false, { kind: "folder", teamFolder: true }),
    "Team folders are always shared with the team.",
  )
  assert.equal(shareBlock("public", "team", false, { kind: "markdown" }), "Public links are off on this Drop.")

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
  assert.equal(shareBlock("public_edit", "team", true, { kind: "folder" }), null)
  for (const kind of ["board", "site", "link"]) assert.ok(shareBlock("public_edit", "personal", true, { kind }))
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
  state.publicLinks = false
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
  state.publicLinks = false
  assert.equal((await doc("# No public links")).share, "private")
  const refused = await call(publish, { markdown: "# x", note: "x", lifetime: "review", share: "team" })
  assert.match(refused.message, /Teams aren't enabled/)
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

test("a public link stays open until someone changes it, and the operator can turn public links off", async () => {
  const shared = await doc("# Launch post")
  assert.equal(permissions(await findDrop(shared.id), null).view, true)
  await updateDrop(await findDrop(shared.id), mate, { share: "team" })
  assert.equal(permissions(await findDrop(shared.id), null).view, false)

  const refused = async () =>
    (await call(publish, { markdown: "# x", note: "x", lifetime: "review", share: "public" })).message
  state.publicLinks = false
  assert.match(await refused(), /Public links are off/)
  state.publicLinks = true
  for (const zero of ["0", " 00 ", "0.0"]) {
    state.publicLinkDays = zero
    assert.match(
      await refused(),
      /Public links are off/,
      `DROP_PUBLIC_LINK_DAYS=${zero} from an older setup still turns them off`,
    )
  }
})

test("the stay-open migration closes links whose window had ended and clears every deadline", async () => {
  const launch = await teamFolder("Launch")
  const open = await doc("# Open", { share: "public_comment" })
  const ended = await doc("# Ended", { share: "public" })
  // The current schema no longer has the column that this migration reads.
  sql.exec("ALTER TABLE drops ADD public_until integer")
  const update = sql.prepare("UPDATE drops SET share = ?, public_until = ? WHERE id = ?")
  update.run("public_comment", Date.now() + DAY_MS, open.id)
  update.run("public", Date.now() - 1, ended.id)
  update.run("public", Date.now() - 1, launch.id)

  sql.exec(migrations().find(({ name }) => name === "0069_public_links_stay_open.sql").sql)
  const read = (id) => ({ ...sql.prepare("SELECT share, public_until FROM drops WHERE id = ?").get(id) })
  assert.deepEqual(read(open.id), { share: "public_comment", public_until: null }, "an open link stays open for good")
  assert.deepEqual(read(launch.id), { share: "team", public_until: null }, "a team folder still reaches the team")
  assert.equal(read(ended.id).public_until, null)
  sql.exec("ALTER TABLE drops DROP COLUMN public_until")

  const reach = async (id) => {
    const drop = await findDrop(id)
    return [permissions(drop, who).view, permissions(drop, null).view]
  }
  assert.deepEqual(await reach(ended.id), [true, false], "on a team Drop an ended link falls back to the team")
  assert.deepEqual(await reach(open.id), [true, true])
  state.mode = "personal"
  assert.deepEqual(await reach(ended.id), [false, false], "on a personal Drop an ended link reaches nobody")
  assert.equal(permissions(await findDrop(ended.id), mate).view, true, "its owner still opens it")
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

test("Shared with me reads the drops someone opened and their team's folders, not every drop", async () => {
  state.mode = "personal"
  sql.prepare("INSERT INTO user (id, name, email, banned) VALUES ('banned', 'Bea', 'bea@example.com', 1)").run()
  const reader = { ...who, teams: { design: "member" } }
  const theirs = (id, extra = {}) => insertDrop(id, { owner_id: "mate", ...extra })
  const folder = { kind: "folder", blob_key: null }
  const teamFolder = (team) => ({ ...folder, visibility: "team", team_folder: 1, team_id: team })
  theirs("opened", { updated_at: 50 })
  theirs("commented", { access: "comment", updated_at: 40 })
  theirs("edited", { access: "edit", updated_at: 40 })
  theirs("tied", { updated_at: 40 })
  theirs("box", { ...folder, updated_at: 30 })
  theirs("boxed", { parent_id: "box", updated_at: 60 })
  theirs("attached", { parent_id: "opened", updated_at: 70 })
  theirs("sketch", { kind: "image", parent_id: "opened", draft_image: 1, updated_at: 70 })
  theirs("closed", { visibility: "private", updated_at: 70 })
  theirs("waiting", { share_review: "pending", updated_at: 70 })
  theirs("trashed", { trashed_at: 5, updated_at: 70 })
  theirs("removed", { quarantined_at: 5, updated_at: 70 })
  theirs("unopened", { updated_at: 70 })
  insertDrop("spam", { owner_id: "banned", updated_at: 70 })
  insertDrop("mine", { updated_at: 70 })
  theirs("design", { ...teamFolder("design"), updated_at: 20 })
  theirs("design-open", { ...teamFolder("design"), share: "public", updated_at: 10 })
  theirs("design-sub", { ...teamFolder("design"), parent_id: "design", updated_at: 70 })
  theirs("sales", { ...teamFolder("sales"), updated_at: 70 })
  const visit = sql.prepare("INSERT INTO drop_visits (user_id, drop_id, at) VALUES ('owner', ?, 1)")
  for (const { id } of sql.prepare("SELECT id FROM drops WHERE id NOT IN ('unopened', 'design')").all()) visit.run(id)

  queries.length = 0
  const ids = async (person) => (await listSharedWithMe(person)).map((drop) => drop.id)
  const expected = ["design", "design-open", "opened", "commented", "edited", "tied", "box"]
  assert.deepEqual(await ids(reader), expected)
  const memberships = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`team-${i}`, "member"]))
  const queryIndex = queries.length
  assert.deepEqual(await ids({ ...reader, teams: { ...memberships, ...reader.teams } }), expected)
  assert.ok(queries[queryIndex].params.length <= 100, `D1 received ${queries[queryIndex].params.length} parameters`)
  const plan = planOf(queries[0])
  assert.deepEqual(plan.match(/^(SEARCH|SCAN) drops .*$/gm), [
    "SEARCH drops USING INDEX drops_root_team_idx (team_id=?)",
    "SEARCH drops USING INDEX sqlite_autoindex_drops_1 (id=?)",
  ])

  queries.length = 0
  assert.deepEqual(await ids(who), ["design-open", "opened", "commented", "edited", "tied", "box"])
  assert.deepEqual(planOf(queries[0]).match(/^(SEARCH|SCAN) drops .*$/gm), [
    "SEARCH drops USING INDEX sqlite_autoindex_drops_1 (id=?)",
  ])
  assert.deepEqual(await ids({ ...who, userId: "nobody" }), [])
})

test("a share change applies even when someone else changed it after the page loaded", async () => {
  const folder = await teamFolder("Plans", "What the team plans")
  const [first, stale] = [await findDrop(folder.id), await findDrop(folder.id)]
  await updateDrop(first, admin, { share: "team_edit" })
  const answered = await updateDrop(stale, admin, { share: "team" })
  assert.equal(answered.share, "team")
  assert.equal((await findDrop(folder.id)).share, "team", "the team no longer edits")
})

test("a repeated share change returns the access already granted by another request", async () => {
  const folder = await teamFolder("Plans", "What the team plans")
  const [first, stale] = [await findDrop(folder.id), await findDrop(folder.id)]
  await updateDrop(first, admin, { share: "team_edit" })
  const answered = await updateDrop(stale, admin, { share: "team_edit" })
  assert.equal(answered.share, "team_edit")
})
