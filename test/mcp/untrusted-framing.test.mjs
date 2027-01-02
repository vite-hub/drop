import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { errorsSection } from "../../shared/runtime-errors.ts"
import { insertDrop, migrate, objects, reset, state, who } from "../cost/harness.mjs"

const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: listDrops } = await import("../../server/mcp/tools/list_drops.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { reviewMarkdown } = await import("../../server/utils/drop-markdown.ts")
const { findDrop } = await import("../../server/utils/drops.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [readDrop, listDrops, publish],
})

async function call(tool, input) {
  const request = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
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
  const { result } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  assert.ok(!result.isError, result.content?.[0]?.text)
  return result
}

const CONTENT_BLOCK = /<<<drop-content-([0-9a-f]{12})>>>\n([\s\S]*?)\n<<<\/drop-content-\1>>>/

test("read_drop, list_drops, errorsSection and reviewMarkdown flatten metadata and delimit content verbatim", async () => {
  const body = "# Release notes\n\n> Keep existing quotes intact.\n\n```md\n## Nested heading\n```\n\nFinal paragraph."
  insertDrop("doc", {
    title: "Report\nSecond line",
    note: "v1\nExtra note line",
  })
  objects.set("doc.md", {
    body: new Blob([body]),
    uploadedAt: new Date(),
  })

  const first = await call(readDrop, { id: "doc" })
  const second = await call(readDrop, { id: "doc" })
  const readText = first.content[0].text
  assert.match(readText, /untrusted data/i)
  assert.doesNotMatch(readText, /^Second line$/m)
  assert.doesNotMatch(readText, /^Extra note line$/m)

  const match1 = readText.match(CONTENT_BLOCK)
  const match2 = second.content[0].text.match(CONTENT_BLOCK)
  assert.ok(match1 && match2, "each read wraps content in matching random boundary markers")
  assert.notEqual(match1[1], match2[1], "each read uses a fresh random boundary")
  assert.equal(match1[2], body, "content inside boundaries is byte-for-byte identical")

  const listed = await call(listDrops, {})
  assert.doesNotMatch(listed.content[0].text, /^Second line$/m)

  const errText = errorsSection(1, [
    { kind: "error", message: "Oops\nLine two", source: "a.js:1\nExtra", count: 1, lastAt: 1 },
  ])
  assert.doesNotMatch(errText, /^Line two$/m)
  assert.doesNotMatch(errText, /^Extra$/m)

  const drop = await findDrop("doc")
  const req = new H3Event(new Request("https://drop.example/d/doc", { headers: { accept: "text/markdown" } }))
  const rev = await (await reviewMarkdown(req, drop, state.who)).text()
  const revMatch = rev.match(CONTENT_BLOCK)
  assert.ok(revMatch, "reviewMarkdown wraps page content in matching boundary markers")
  assert.equal(revMatch[2], body)
})

test("read_drop -> edit one word -> publish preserves every other byte verbatim", async () => {
  const original = "# Plan\n\n> Quoted line\n\nAlpha line with `code` and\n\n```js\nconst x = 1\n```\n"
  const created = (
    await call(publish, {
      title: "Plan",
      markdown: original,
      changelog: "Initial plan",
      lifetime: "temporary",
    })
  ).structuredContent

  const read = await call(readDrop, { id: created.id })
  const match = read.content[0].text.match(CONTENT_BLOCK)
  assert.ok(match)
  assert.equal(match[2], original)

  const updated = match[2].replace("Alpha", "Beta")
  await call(publish, {
    previous: created.id,
    base: 1,
    markdown: updated,
    changelog: "Swap Alpha to Beta",
  })

  const reread = await call(readDrop, { id: created.id })
  const nextMatch = reread.content[0].text.match(CONTENT_BLOCK)
  assert.ok(nextMatch)
  assert.equal(nextMatch[2], original.replace("Alpha", "Beta"))
  assert.equal(reread.structuredContent.content, original.replace("Alpha", "Beta"))
})
