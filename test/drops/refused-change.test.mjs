import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"
import { mcpClient, toolResult } from "../mcp/client.mjs"

const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: updateTool } = await import("../../server/mcp/tools/update_drop.ts")
const { createDocDrop } = await import("../../server/utils/drops.ts")
const callTool = mcpClient([publish, updateTool])

// A call that is refused leaves the drop as it was. Its caller reads the refusal as "nothing happened".
migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  state.publicLinks = false
  insertDrop("box", { kind: "folder", blob_key: null })
})
const saved = () => sql.prepare("SELECT * FROM drops ORDER BY id").all()

const refusals = [
  ["moving it into a folder", "its own lifetime", {}, { folder: "box", lifetime: "keep", keepReason: "Plan" }],
  ["moving it into a folder", "a share this Drop refuses", { share: "private" }, { folder: "box", share: "public" }],
  [
    "moving it into a folder",
    "an address that isn't a page",
    { kind: "link", site_url: "https://a.example", blob_key: null },
    { folder: "box", url: "javascript:1" },
  ],
  [
    "restoring it",
    "its own lifetime inside a folder",
    { trashed_at: 5, parent_id: "box" },
    { trash: false, lifetime: "keep", keepReason: "Plan" },
  ],
  ["restoring it", "a share this Drop refuses", { trashed_at: 5, share: "private" }, { trash: false, share: "public" }],
]
for (const [action, reason, drop, change] of refusals)
  test(`${action} together with ${reason} is refused and changes nothing`, async () => {
    insertDrop("doc", drop)
    const before = saved()
    assert.equal(toolResult(await callTool(updateTool, { id: "doc", ...change })).isError, true)
    assert.deepEqual(saved(), before)
  })

test("a drop moved out of its folder may get its own lifetime in the same call", async () => {
  insertDrop("doc", { parent_id: "box", share: "private" })
  const result = toolResult(
    await callTool(updateTool, { id: "doc", folder: "", lifetime: "keep", keepReason: "Plan", slug: "plan" }),
  )
  assert.equal(result.isError, undefined, result.message)
  const { parent_id, lifetime, slug } = sql.prepare("SELECT * FROM drops WHERE id = 'doc'").get()
  assert.deepEqual({ parent_id, lifetime, slug }, { parent_id: null, lifetime: "keep", slug: "plan" })
})

test("publishing a version into a folder that is gone publishes nothing", async () => {
  const first = await createDocDrop(who, { filename: "plan.md", bytes: new TextEncoder().encode("# Plan\n\nOne") })
  const before = saved()
  const next = { previous: first.id, base: 1, markdown: "# Plan\n\nTwo", changelog: "Second" }
  assert.match(toolResult(await callTool(publish, { ...next, folder: "gone" })).message, /No folder you can add to/)
  assert.deepEqual(saved(), before)
  const moved = toolResult(await callTool(publish, { ...next, folder: "box" }))
  assert.equal(moved.version, 2, moved.message)
  assert.equal(sql.prepare("SELECT parent_id FROM drops WHERE id = ?").get(first.id).parent_id, "box")
})

test("publishing a version cannot move a browser note", async () => {
  const first = await createDocDrop(who, { filename: "plan.md", bytes: new TextEncoder().encode("# Plan\n\nOne") })
  sql.prepare("UPDATE drops SET role = 'notes' WHERE id = ?").run(first.id)
  const before = saved()
  const next = { previous: first.id, base: 1, markdown: "# Plan\n\nTwo", changelog: "Second" }
  const result = toolResult(await callTool(publish, { ...next, folder: "box" }))
  assert.match(result.message, /Browser notes cannot be moved/)
  assert.deepEqual(saved(), before)
})

test("a refused attachment slug leaves the published version alone", async () => {
  insertDrop("parent")
  const first = await createDocDrop(who, { filename: "plan.md", bytes: new TextEncoder().encode("# Plan\n\nOne") })
  sql.prepare("UPDATE drops SET parent_id = 'parent' WHERE id = ?").run(first.id)
  const before = saved()
  const next = { previous: first.id, base: 1, markdown: "# Plan\n\nTwo", changelog: "Second" }
  const result = toolResult(await callTool(publish, { ...next, slug: "new-plan" }))
  assert.match(result.message, /No drop with that id/)
  assert.deepEqual(saved(), before)
})
