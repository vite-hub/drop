import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { test, vi } from "vite-plus/test"
import root from "../../server/middleware/2.markdown-skill.ts"

vi.mock("../../server/routes/agents.md.get", () => ({ default: () => "agent guide" }))

test.each([
  ["text/markdown;q=0", false],
  ["text/markdown;q=0.2, text/html", false],
  ["text/html, text/markdown", false],
  ["TEXT/MARKDOWN, text/html", true],
  ["text/markdown, text/html;q=0.2", true],
])("the home page negotiates %s", async (accept, markdown) => {
  const event = new H3Event(new Request("https://drop.example/", { headers: { accept } }))
  assert.equal(await root(event), markdown ? "agent guide" : undefined)
  assert.equal(event.res.headers.get("vary"), "Accept")
  assert.equal(event.res.headers.get("content-type"), markdown ? "text/markdown; charset=utf-8" : null)
})
