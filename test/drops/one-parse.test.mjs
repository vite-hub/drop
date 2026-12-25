import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { mcpClient } from "../mcp/client.mjs"
import { migrate, reset, settle, state, who } from "../cost/harness.mjs"

const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { findDrop, readText } = await import("../../server/utils/drops.ts")
const { renderMarkdownBody, renderMarkdownCached, renderPlugins } =
  await import("../../server/utils/markdown-document.ts")

// Every parse starts the frontmatter plugin once, in lint and in the renderer alike.
let parses = 0
const frontmatter = renderPlugins.find((plugin) => plugin.name === "frontmatter")
const pre = frontmatter.pre
frontmatter.pre = function (...args) {
  parses++
  return pre.apply(this, args)
}

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  parses = 0
})

const rpc = mcpClient([publish])
const publishDoc = async (markdown) => {
  const body = await rpc(publish, { markdown, note: "First", lifetime: "review" })
  assert.equal(body.result.isError, undefined, JSON.stringify(body))
  const { blobKey } = await findDrop(body.result.structuredContent.id)
  await settle()
  return blobKey
}
const stored = async (blobKey) => (await renderMarkdownCached(blobKey, () => readText(blobKey))).html

const POLL = "::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::\n"

test("publishing a doc parses it once, polls included", async () => {
  const blobKey = await publishDoc(`# Plan\n\nWe decide.\n\n${POLL}`)
  assert.equal(parses, 1)
  assert.match(await stored(blobKey), /data-drop-poll="layout"/)
  assert.equal(parses, 1, "the page reads the render publish stored")
})

test("a doc with a ::before-after block still publishes and renders", async () => {
  const blobKey = await publishDoc(`# Change

::before-after{target="#save" priority=2}
:::screenshot{src="https://drop.example/f/before.png" alt="Old" href="https://main.example/orders"}
:::
:::screenshot{src="https://drop.example/f/after.png" alt="New" href="https://pr.example/orders"}
:::
::
`)
  assert.match(await stored(blobKey), /before\.png/)
})

test("unsafe markup in a published doc is stripped exactly as when the renderer parses it itself", async () => {
  const markdown = [
    "# Unsafe",
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    '<a href="https://example.com" onclick="alert(1)">link</a>',
    "[bad](javascript:alert(1)) [worse](JaVaScRiPt:alert(1))",
    "<foo-bar>unknown</foo-bar>",
  ].join("\n\n")
  const html = await stored(await publishDoc(markdown))
  assert.doesNotMatch(html, /<script|<foo-bar|onerror|onclick|href="?javascript:/i)
  const alone = (await renderMarkdownBody(markdown, "00000000-0000-4000-8000-000000000000.md")).html
  assert.equal(html, alone)
})
