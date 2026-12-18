import assert from "node:assert/strict"
import * as v from "valibot"
import { test } from "vite-plus/test"
import { insertDrop, migrate, reset, sql } from "../cost/harness.mjs"

const { actorOf } = await import("../../server/utils/comments.ts")
const { WriterAgentInput } = await import("../../shared/agent.ts")
const { declaredAgent } = await import("../../shared/agents.ts")
const { recordAction } = await import("../../server/utils/drop-actions.ts")

migrate()

const codex = { userId: "owner", actorKind: "agent", actorName: "Codex" }

test("a gateway's through label replaces the OAuth client in via", () => {
  assert.deepEqual(actorOf(codex, { harness: "Claude Code", through: "Everyplace" }), {
    id: "codex",
    name: "Claude Code",
    via: "Everyplace",
  })
  assert.deepEqual(actorOf(codex, { harness: "Claude Code" }), { id: "codex", name: "Claude Code", via: "Codex" })
  assert.deepEqual(actorOf(codex, { through: "Everyplace" }), { id: "codex", name: "Codex" })
  assert.deepEqual(declaredAgent("Codex", "Claude Code", "Everyplace"), {
    label: "Claude Code",
    logo: "/agents/claude.svg",
    via: "Everyplace",
  })
})

test("through is a bounded display label that never changes who signed in", () => {
  assert.equal(actorOf(codex, { harness: "Claude Code", through: "Claude" }).id, "codex")
  assert.equal(actorOf({ ...codex, actorKind: "browser" }, { through: "Everyplace" }), undefined)
  assert.ok(v.is(WriterAgentInput, { harness: "Claude Code", through: "Everyplace" }))
  for (const through of ["", "   ", "x".repeat(81), "Every\nplace", "Every place"])
    assert.equal(v.is(WriterAgentInput, { through }), false, JSON.stringify(through))
})

test("an action a gateway carried records the gateway as via", async () => {
  reset()
  insertDrop("doc")
  await recordAction({ id: "doc", version: 1 }, codex, "resources", { harness: "Claude Code", through: "Everyplace" })
  const { agent } = sql.prepare("SELECT agent FROM drop_actions WHERE drop_id = 'doc'").get()
  assert.deepEqual(JSON.parse(agent), { name: "Claude Code", image: "/agents/claude.svg", via: "Everyplace" })
})
