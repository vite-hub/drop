import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"
import { mcpClient, toolResult } from "./client.mjs"

const { default: nameUnknownFields } = await import("../../server/plugins/unknown-fields.ts")
const { MCP_INSTRUCTIONS } = await import("../../shared/mcp.ts")
const { siteCommentTools } = await import("../../server/mcp/site-comments.ts")
const { default: dropPatch } = await import("../../server/api/drops/[id].patch.ts")
const files = readdirSync(new URL("../../server/mcp/tools", import.meta.url)).map((file) => file.replace(/\.ts$/, ""))
const tools = [
  ...(await Promise.all(files.map(async (name) => (await import(`../../server/mcp/tools/${name}.ts`)).default))),
  ...siteCommentTools,
]
const callTool = mcpClient(tools)

// A field a tool ignores looks to its caller like one it applied: update_drop with `visibility: "private"` used to answer
// "Updated" about a drop it had left public.
migrate()
await nameUnknownFields()
beforeEach(() => {
  reset()
  insertDrop("doc")
})

for (const tool of tools)
  test(`${tool.name} refuses a field it does not have`, async () => {
    state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
    const result = toolResult(await callTool(tool, { visibility: "private" }))
    assert.equal(result.isError, true)
    assert.match(result.message, /Unknown field "visibility"\. Remove it/)
  })

test("the instructions name the tools that take agentKey", async () => {
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const taking = []
  for (const tool of tools) {
    const { message } = toolResult(await callTool(tool, { agentKey: crypto.randomUUID() }))
    if (!message?.includes('Unknown field "agentKey"')) taking.push(tool.name)
  }
  const [, named] = MCP_INSTRUCTIONS.match(/as agentKey on ([\w, ]+)\./)
  assert.deepEqual(named.split(/, | and /).sort(), taking.sort())
})

test("changing a drop refuses a field it does not have and saves none of the others", async () => {
  state.who = who
  const event = new H3Event(
    new Request("https://drop.example/api/drops/doc", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "New", visibility: "private" }),
    }),
  )
  event.context.params = { id: "doc" }
  const answer = await Promise.resolve()
    .then(() => dropPatch(event))
    .catch((error) => error)
  assert.equal((await toResponse(answer, event)).status, 400)
  assert.equal(sql.prepare("SELECT title FROM drops WHERE id = 'doc'").get().title, "doc")
})
