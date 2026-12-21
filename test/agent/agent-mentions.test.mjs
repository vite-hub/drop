import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, seed } from "./people.mjs"

const { agentsByIds, canMentionAgent, registerWriter, searchAgents } =
  await import("../../server/utils/agent-mentions.ts")

migrate()
beforeEach(seed)
afterEach(settle)

test("only an authenticated agent can register its private key and same-name sessions remain distinct", async () => {
  const key = crypto.randomUUID()
  await assert.rejects(registerWriter(ada, "doc", key))
  const first = await registerWriter(agent, "doc", key)
  const second = await registerWriter(agent, "doc", crypto.randomUUID())
  assert.notEqual(first.agentTarget, second.agentTarget)
  assert.equal((await registerWriter(agent, "doc", key)).agentTarget, first.agentTarget)
  assert.equal((await searchAgents("doc", "ada", "claude", 20)).length, 2)
  assert.deepEqual(await searchAgents("doc", "mate", "", 20), [])
  const [person] = await agentsByIds([first.agentTarget])
  assert.match(person.username, /^agent\.[\da-f]{10}$/)
  assert.deepEqual(await searchAgents("doc", "ada", person.username, 20), [person])
  assert.equal(await canMentionAgent("doc", "ada", first.agentTarget), true)
  assert.equal(await canMentionAgent("doc", "mate", first.agentTarget), false)
  assert.equal(await canMentionAgent("other", "ada", first.agentTarget), false)
  assert.ok(!JSON.stringify(sql.prepare("SELECT * FROM agent_targets").all()).includes(key))
})
