import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { readFileSync } from "node:fs"
import { event, insertDrop, queries, sql, state, migrate, reset, who } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: listDrops } = await import("../../server/mcp/tools/list_drops.ts")
const { default: createFolder } = await import("../../server/mcp/tools/create_folder.ts")
const { default: labelsGet } = await import("../../server/api/labels/index.get.ts")
const { default: labelPatch } = await import("../../server/api/labels/[key].patch.ts")
const { createDocDrop, dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { createSiteDrop } = await import("../../server/utils/review.ts")
const { labelLetter } = await import("../../shared/label-tones.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, readDrop, listDrops, createFolder],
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
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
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
const doc = (extra = {}) => ({ markdown: "# Plan\n\nOne", note: "First", lifetime: "review", ...extra })
const repo = (name) => `github.com/acme/${name}`
const from = (name, extra = {}) =>
  doc({ agent: { model: "m", session: { project: name, repository: repo(name) } }, ...extra })
const idOf = async (tool, input) => (await call(tool, input)).structuredContent
const labelOf = async (id) => (await dropDetail(await findDrop(id), who, "https://drop.example")).label

test("a drop from no project takes PERS, created lazily, and numbers count up", async () => {
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_labels").get().n, 0)
  const first = await idOf(publish, doc())
  const second = await idOf(publish, doc())
  assert.equal(first.label.id, "PERS-1")
  assert.equal(second.label.id, "PERS-2")
  assert.equal(first.label.definitionId, second.label.definitionId)
  assert.equal(first.label.name, "Personal")
  assert.equal(sql.prepare("SELECT locked FROM drop_labels WHERE key = 'PERS'").get().locked, 1)
  assert.match((await call(publish, doc())).content[0].text, /PERS-3 /)
})

test("a drop made in the browser, with no project, takes PERS too", async () => {
  state.who = who
  const made = await createDocDrop(who, { filename: "note.md", bytes: new TextEncoder().encode("# Note") }, event("/"))
  assert.equal(sql.prepare("SELECT label_key, label_number FROM drops WHERE id = ?").get(made.id).label_key, "PERS")
})

test("ordinary browser site reviews get an ID; browser notes do not", async () => {
  state.who = who
  const site = await createSiteDrop(who, { url: "https://preview.example.com", lifetime: "temporary" }, event("/"))
  const notes = await createSiteDrop(
    who,
    { url: "https://notes.example.com", lifetime: "temporary", role: "notes" },
    event("/"),
  )
  assert.equal((await dropDetail(await findDrop(site.id), who, "https://drop.example")).label.id, "PERS-1")
  assert.ok(!(await dropDetail(await findDrop(notes.id), who, "https://drop.example")).label)
})

test("the same display ID from another owner gets a different filter identity", async () => {
  const first = await idOf(publish, doc())
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.who = { ...state.who, userId: "mate", email: "mate@example.com" }
  const second = await idOf(publish, doc())
  assert.equal(first.label.id, second.label.id)
  assert.notEqual(first.label.definitionId, second.label.definitionId)
})

test("a project gets a label once: key from label.key or the project, then it never changes", async () => {
  const first = await idOf(publish, from("vitehub-drop", { label: { key: "vhub", color: "#112233", name: "ViteHub" } }))
  assert.equal(first.label.id, "VHUB-1")
  assert.equal(first.label.color, "#112233")
  const again = await idOf(publish, from("vitehub-drop", { label: { key: "othr", color: "#445566" } }))
  assert.equal(again.label.id, "VHUB-2")
  assert.equal(again.label.key, "VHUB")
  assert.equal(again.label.color, "#445566")
  assert.equal(again.label.name, "ViteHub")
  const derived = await idOf(publish, from("Linear Sync"))
  assert.equal(derived.label.key, "LINE")
  const clash = await idOf(publish, from("Linear Other"))
  assert.notEqual(clash.label.key, "LINE")
  assert.match(clash.label.key, /^[A-Z]{4}$/)
  const renamedLookalike = await idOf(publish, from("ViteHub"))
  assert.notEqual(renamedLookalike.label.key, "VHUB", "a project only matches its own reference, never a label's name")
})

test("crowded project keys skip occupied suffixes in order and stay scoped to the owner", async () => {
  const add = sql.prepare("INSERT INTO drop_labels (owner_id, key, name, color) VALUES (?, ?, 'Vite', '#112233')")
  for (const suffix of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") add.run(who.userId, "VIT" + suffix)
  add.run(who.userId, "ACME")
  add.run(who.userId, "VIAA")
  add.run(who.userId, "VIAC")
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  add.run("mate", "VIAB")
  const first = await idOf(publish, from("vite-new", { label: { key: "acme" } }))
  assert.equal(first.label.id, "VIAB-1")
  assert.ok(queries.filter(({ query }) => query.includes('insert into "drop_labels"')).length <= 3)
  const [second, third] = await Promise.all([idOf(publish, from("vite-next")), idOf(publish, from("vite-next"))])
  assert.deepEqual([second.label.id, third.label.id].sort(), ["VIAD-1", "VIAD-2"])
})

test("a project with no repository takes the general label, whatever its name", async () => {
  const general = await idOf(publish, doc({ agent: { model: "m", session: { project: "Linear" } } }))
  assert.equal(general.label.id, "PERS-1")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_labels WHERE project_ref = 'Linear'").get().n, 0)
})

test("one repository is one label, however it's spelled, keyed by its last part", async () => {
  const session = (repository) => doc({ agent: { model: "m", session: { project: "vitehub/drop", repository } } })
  const first = await idOf(publish, session("https://github.com/Vite-Hub/drop.git"))
  const second = await idOf(publish, session("git@github.com:vite-hub/drop"))
  const third = await idOf(publish, session("github.com/vite-hub/drop/"))
  const fourth = await idOf(publish, session("ssh://git@github.com/vite-hub/drop.git"))
  const fifth = await idOf(publish, session("https://github.com/vite-hub/drop.git/"))
  assert.deepEqual(
    [first, second, third, fourth, fifth].map((item) => item.label.id),
    ["DROP-1", "DROP-2", "DROP-3", "DROP-4", "DROP-5"],
  )
  assert.equal(first.label.name, "vitehub/drop")
})

test("a label made from a project's name moves onto its repository, keeping its key and numbers", async () => {
  sql
    .prepare(
      "INSERT INTO drop_labels (owner_id, key, project_ref, name, color, next) VALUES (?, 'VITE', 'vite-doctor', 'vite-doctor', '#6ac639', 3)",
    )
    .run(who.userId)
  const [first, second] = await Promise.all([idOf(publish, from("vite-doctor")), idOf(publish, from("vite-doctor"))])
  assert.deepEqual([first.label.id, second.label.id].sort(), ["VITE-3", "VITE-4"])
  const later = await idOf(publish, from("vite-doctor", { agent: { session: { repository: repo("vite-doctor") } } }))
  assert.equal(later.label.id, "VITE-5")
})

test("a fork cannot adopt a label already bound to another repository", async () => {
  const original = await idOf(publish, from("drop"))
  const fork = await idOf(
    publish,
    doc({ agent: { session: { project: repo("drop"), repository: "github.com/alex/drop" } } }),
  )
  assert.notEqual(fork.label.key, original.label.key)
  assert.equal((await idOf(publish, from("drop"))).label.id, "DROP-2")
})

test("a project's logo is an SVG kept inline, or an https URL; anything else is refused", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>'
  const inline = await labelOf((await idOf(publish, from("drop", { label: { icon: svg } }))).id)
  assert.equal(inline.icon, `data:image/svg+xml;base64,${btoa(svg)}`)
  for (const icon of [
    `data:image/svg+xml,${encodeURIComponent(svg)}`,
    ` data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)} `,
    `data:image/svg+xml;charset=UTF-8;base64,${btoa(svg)}`,
  ]) {
    const encoded = await labelOf((await idOf(publish, from("drop", { label: { icon } }))).id)
    assert.equal(encoded.icon, inline.icon)
  }
  const url = await labelOf((await idOf(publish, from("drop", { label: { icon: "https://example.com/logo.svg" } }))).id)
  assert.equal(url.icon, "https://example.com/logo.svg")
  for (const icon of [
    '<svg onload="alert(1)"></svg>',
    "<svg><script>alert(1)</script></svg>",
    "<div>not a logo</div>",
    "data:image/png;base64,AAAA",
    "http://example.com/logo.svg",
    `<svg>${"x".repeat(9000)}</svg>`,
  ])
    assert.match((await call(publish, from("drop", { label: { icon } }))).message ?? "", /icon must be/)
})

test("a label with a GitHub repository and no logo shows the owner's avatar; a stored logo wins", async () => {
  const avatar = "https://github.com/vite-hub.png?size=64"
  const session = (repository) => doc({ agent: { model: "m", session: { project: "drop", repository } } })
  const hosted = await idOf(publish, session("https://github.com/vite-hub/drop"))
  assert.equal((await labelOf(hosted.id)).icon, avatar)
  sql.prepare("UPDATE drop_labels SET project_ref = 'repo:vite-hub/drop' WHERE key = 'DROP'").run()
  assert.equal((await labelOf(hosted.id)).icon, avatar, "a hostless owner/repo is a GitHub repository too")
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
  const stored = await idOf(publish, from("app", { label: { icon: svg } }))
  assert.equal((await labelOf(stored.id)).icon, `data:image/svg+xml;base64,${btoa(svg)}`)
  const gitlab = await idOf(publish, session("https://gitlab.com/acme/tool"))
  assert.equal((await labelOf(gitlab.id)).icon, null)
  const personal = await idOf(publish, doc())
  assert.equal((await labelOf(personal.id)).icon, null)
  sql
    .prepare(
      "INSERT INTO drop_labels (owner_id, key, project_ref, name, color, next) VALUES (?, 'LINE', 'Linear', 'Linear', '#6ac639', 2)",
    )
    .run(who.userId)
  insertDrop("titled", { owner_id: who.userId, label_key: "LINE", label_number: 1 })
  assert.equal((await labelOf("titled")).icon, null)
  state.who = who
  const listed = Object.fromEntries((await labelsGet(event("/api/labels"))).map((label) => [label.key, label.icon]))
  assert.deepEqual(listed, {
    DROP: avatar,
    APPX: `data:image/svg+xml;base64,${btoa(svg)}`,
    DROA: null,
    PERS: null,
    LINE: null,
  })
})

test("the label in MCP output leaves out its logo", async () => {
  const made = await idOf(publish, from("drop", { label: { icon: "https://example.com/logo.svg" } }))
  const read = (await call(readDrop, { id: made.id })).structuredContent
  const listed = (await call(listDrops, {})).structuredContent.drops[0]
  for (const label of [made.label, read.label, listed.label]) {
    assert.equal(label.id, "DROP-1")
    assert.ok(!("icon" in label))
  }
})

test("requesting file and archive upload URLs allows up to 3 KB of SVG", async ({ onTestFinished }) => {
  state.contentOrigin = "https://*-drop.example"
  onTestFinished(() => {
    delete state.contentOrigin
  })
  const svg = (desc) => `<svg xmlns="http://www.w3.org/2000/svg"><desc>${desc}</desc></svg>`
  const small = svg("x".repeat(3072 - Buffer.byteLength(svg(""))))
  const large = small.replace("</desc>", "x</desc>")
  for (const input of [{ file: { name: "notes.md" }, images: [{ name: "logo.png" }] }, { archive: {} }]) {
    const options = { ...input, markdown: undefined }
    const accepted = await call(publish, from("drop", { ...options, label: { icon: small } }))
    assert.match(accepted.structuredContent?.uploadUrl ?? accepted.message, /\/api\/uploads\//)
    const refused = await call(publish, from("drop", { ...options, label: { icon: large } }))
    assert.match(refused.message, /SVG logo .* at most 3 KB/)
  }
  const inline = await labelOf((await idOf(publish, from("drop", { label: { icon: large } }))).id)
  assert.equal(inline.icon, `data:image/svg+xml;base64,${btoa(large)}`)
})

test("numbers are never reused, a new version keeps its ID, and concurrent publishes get distinct numbers", async () => {
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => idOf(publish, from("drop-app", { label: { key: "DROP" } }))))
  assert.deepEqual([a, b, c].map((item) => item.label.id).sort(), ["DROP-1", "DROP-2", "DROP-3"])
  const next = await idOf(
    publish,
    from("drop-app", { previous: a.id, markdown: "# Plan\n\nTwo", label: { key: "OTHR", color: "#112233" } }),
  )
  assert.equal(next.version, 2)
  assert.equal(next.label.id, a.label.id)
  assert.equal(next.label.definitionId, a.label.definitionId)
  assert.equal(next.label.color, "#112233")
  sql.prepare("DELETE FROM drops WHERE id = ?").run(c.id)
  const later = await idOf(publish, from("drop-app"))
  assert.equal(later.label.id, "DROP-4", "a deleted drop's number stays spent")
  assert.equal(sql.prepare("SELECT next FROM drop_labels WHERE key = 'DROP'").get().next, 5)
  assert.throws(() => sql.prepare("UPDATE drops SET label_number = 1 WHERE id = ?").run(later.id))
})

test("folders and links to outside get no label; a link to a drop shows its target's", async () => {
  const target = await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  const folder = await idOf(createFolder, { title: "Reviews", lifetime: "review" })
  assert.equal(folder.label, undefined)
  const inside = await idOf(publish, {
    link: { url: `https://drop.example/d/${target.id}` },
    folder: folder.id,
    note: "link",
  })
  const outside = await idOf(publish, {
    link: { url: "https://github.com/acme/app/pull/1" },
    folder: folder.id,
    note: "pr",
  })
  assert.equal(outside.label, undefined)
  assert.equal(sql.prepare("SELECT next FROM drop_labels WHERE key = 'VHUB'").get().next, 2)
  assert.equal(sql.prepare("SELECT label_key FROM drops WHERE id = ?").get(inside.id).label_key, null)
  const listed = (await call(listDrops, { folder: folder.id })).structuredContent.drops
  assert.equal(listed.find((item) => item.id === inside.id).label.id, "VHUB-1")
  assert.equal(listed.find((item) => item.id === outside.id).label, undefined)
})

test("read_drop and list_drops show the ID before the title", async () => {
  const made = await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  const read = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(read, /^VHUB-1 Plan \(markdown v1/m)
  assert.match((await call(listDrops, {})).content[0].text, /- VHUB-1 Plan \(markdown v1/)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(detail.label.id, "VHUB-1")
  assert.equal(detail.label.name, "vitehub-drop")
  assert.equal(detail.label.key, "VHUB")
})

test("labels list and edit through the API, never the key", async () => {
  await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  state.who = who
  const list = await labelsGet(event("/api/labels"))
  assert.deepEqual(list.map((label) => label.key).sort(), ["VHUB"])
  const patch = (key, body) => {
    const request = new H3Event(
      new Request(`https://drop.example/api/labels/${key}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    )
    request.context.params = { key }
    request.context.log = { set() {}, error() {}, warn() {} }
    return labelPatch(request)
  }
  const edited = await patch("VHUB", {
    name: "Hub",
    color: "#abcdef",
    icon: "https://example.com/i.png",
    description: "d",
  })
  assert.deepEqual(
    [edited.name, edited.color, edited.icon, edited.description],
    ["Hub", "#abcdef", "https://example.com/i.png", "d"],
  )
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
  const editedSvg = await patch("VHUB", { icon: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` })
  assert.equal(editedSvg.icon, `data:image/svg+xml;base64,${btoa(svg)}`)
  await assert.rejects(patch("VHUB", { key: "NEWK" }))
  await assert.rejects(patch("VHUB", { color: "red" }))
  await assert.rejects(patch("NOPE", { name: "x" }), { status: 404 })
  state.who = { ...who, actorKind: "agent" }
  await assert.rejects(patch("VHUB", { name: "x" }), { status: 403 })
})

test("an existing PERS project keeps its label while personal numbering continues on MISC", async () => {
  const insert = sql.prepare(
    "INSERT INTO drop_labels (owner_id, key, project_ref, name, color, next, locked) VALUES ('owner', ?, ?, ?, '#6b7280', ?, ?)",
  )
  insert.run("MISC", null, "Misc", 2, 1)
  insert.run("PERS", "Personal Website", "Personal Website", 5, 0)
  insertDrop("old", { label_key: "MISC", label_number: 1 })
  sql.exec(readFileSync("server/databases/default/migrations/20261203080000_drop_general_label/migration.sql", "utf8"))
  assert.equal(sql.prepare("SELECT label_key FROM drops WHERE id = 'old'").get().label_key, "MISC")
  assert.equal((await idOf(publish, doc())).label.id, "MISC-2")
  assert.equal((await idOf(publish, from("Personal Website"))).label.id, "PERS-5")
})

test("the general label's migration turns MISC into PERS, keeping every number, and leaves project labels alone", () => {
  const insert = sql.prepare(
    "INSERT INTO drop_labels (owner_id, key, project_ref, name, color, next, locked) VALUES ('owner', ?, ?, ?, '#6b7280', 3, ?)",
  )
  insert.run("MISC", null, "Misc", 1)
  insert.run("LINE", "Linear", "Linear", 0)
  insertDrop("a", { label_key: "MISC", label_number: 1 })
  insertDrop("b", { label_key: "MISC", label_number: 2 })
  insertDrop("c", { label_key: "LINE", label_number: 1 })
  sql.exec(readFileSync("server/databases/default/migrations/20261203080000_drop_general_label/migration.sql", "utf8"))
  const labels = sql.prepare("SELECT key, name, next, locked FROM drop_labels ORDER BY key").all()
  assert.deepEqual(
    labels.map((row) => [row.key, row.name, row.next, row.locked]),
    [
      ["LINE", "Linear", 3, 0],
      ["PERS", "Personal", 3, 1],
    ],
  )
  const drops = sql.prepare("SELECT id, label_key, label_number FROM drops ORDER BY id").all()
  assert.deepEqual(
    drops.map((row) => `${row.id} ${row.label_key}-${row.label_number}`),
    ["a PERS-1", "b PERS-2", "c LINE-1"],
  )
})

test("a label without a logo shows the first letter of its name's last part", () => {
  assert.equal(labelLetter("vite-hub/drop"), "D")
  assert.equal(labelLetter("Personal"), "P")
  assert.equal(labelLetter("  /ñandú/"), "Ñ")
  assert.equal(labelLetter("--"), "?")
})
