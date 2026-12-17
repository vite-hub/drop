import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { event, insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: readLink } = await import("../../server/api/links/[id].get.ts")
const { createDocDrop } = await import("../../server/utils/drops.ts")
await import("../../server/utils/markdown-document.ts")
const teammate = { ...who, userId: "teammate", email: "teammate@example.com" }

migrate()
beforeEach(() => {
  reset()
  state.mode = "team"
  sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(teammate.userId, "Owner", teammate.email)
  insertDrop("shared-doc", { share: "team_edit", lifetime: "keep" })
})

test("latest link metadata identifies the publishing account, not the owner or actor name", async () => {
  const publish = (actor, base) =>
    createDocDrop(actor, {
      filename: "shared-doc.md",
      supersedes: "shared-doc",
      base,
      bytes: new TextEncoder().encode("# Updated source"),
    })
  const linkAs = async (viewer) => {
    state.who = viewer
    const request = event("/api/links/shared-doc")
    request.context.params = { id: "shared-doc" }
    const link = await readLink(request)
    assert.equal(request.res.headers.get("Cache-Control"), "private, no-store")
    assert.equal("publisherId" in link, false)
    return link
  }

  await publish(teammate, 1)
  assert.equal((await linkAs(who)).latestMine, undefined)
  assert.equal((await linkAs(teammate)).latestMine, true)

  await publish({ ...who, actorKind: "agent", actorName: "Executor" })
  const ownLink = await linkAs(who)
  assert.equal(ownLink.latest, 3)
  assert.equal(ownLink.latestMine, true)
  assert.equal((await linkAs(teammate)).latestMine, undefined)
})
