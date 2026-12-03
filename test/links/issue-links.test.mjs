import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

let key = 0
const render = async (source) => (await renderMarkdownCached(`issue-links-${key++}.md`, async () => source)).html
const links = (html) => [...html.matchAll(/<a href="([^"]+)"[^>]*>#(\d+)<\/a>/g)].map(([, href, n]) => `${n} ${href}`)

test("#N links to the pull request the doc links to, in the heading and the text", async () => {
  const html = await render(
    "# Reply about #12\n\nAbout #12, merged without screenshots. It is [app #12](https://github.com/acme/app/pull/12); the fix is in https://github.com/acme/tools/pull/318.\n",
  )
  assert.deepEqual(links(html), ["12 https://github.com/acme/app/pull/12", "12 https://github.com/acme/app/pull/12"])
})

test("with one repository in the doc, any #N links to it", async () => {
  const html = await render("Fixed in #7 and #8 (see https://github.com/acme/app).\n")
  assert.deepEqual(links(html), ["7 https://github.com/acme/app/issues/7", "8 https://github.com/acme/app/issues/8"])
})

test("#N stays text when the doc names no repository, or two and not that number", async () => {
  assert.deepEqual(links(await render("Fixed in #7.\n")), [])
  const two = await render("#7 here, https://github.com/acme/app/pull/1 and https://github.com/acme/tools/pull/2.\n")
  assert.deepEqual(links(two), [])
})

test("#N inside code, a link, or a word stays as it is", async () => {
  const html = await render(
    "See https://github.com/acme/app. `#7` in code, [the #8 link](https://example.com), color#9, Q-#10, and #11.\n",
  )
  assert.deepEqual(links(html), ["11 https://github.com/acme/app/issues/11"])
})

test("#N stays text when two repositories in the doc each have that number", async () => {
  const html = await render(
    "See #12: https://github.com/acme/app/pull/12 and https://github.com/acme/tools/issues/12.\n",
  )
  assert.deepEqual(links(html), [])
})
