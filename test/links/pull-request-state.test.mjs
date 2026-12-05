import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { migrate, reset } from "../cost/harness.mjs"

const { withPullRequestStates } = await import("../../server/utils/pull-request-state.ts")
const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const asked = []
migrate()
beforeEach(reset)
afterEach(() => {
  vi.unstubAllGlobals()
  asked.length = 0
})

function github(pulls) {
  vi.stubGlobal("fetch", async (url) => {
    const { pathname } = new URL(url)
    asked.push(pathname)
    const pull = pulls[pathname.split("/").pop()]
    return pull ? Response.json(pull) : new Response("Not Found", { status: 404 })
  })
}

const link = (number) => `[acme/portal#${number}](https://github.com/acme/portal/pull/${number})`
const states = (html) => [...html.matchAll(/data-pr-state="(\w+)"/g)].map(([, state]) => state)

test("a pull request's chip shows open, draft, merged or closed in place of the organization's avatar", async () => {
  github({
    1: { state: "open", draft: false, merged: false },
    2: { state: "open", draft: true, merged: false },
    3: { state: "closed", draft: false, merged: true },
    4: { state: "closed", draft: false, merged: false },
  })
  const { html } = await renderMarkdownCached("pr-states.md", async () => [1, 2, 3, 4].map(link).join("\n\n"))
  assert.match(html, /<img class="cp-img" src="https:\/\/github\.com\/acme\.png/, "rendered with the avatar")
  const shown = await withPullRequestStates(html)
  assert.deepEqual(states(shown), ["open", "draft", "merged", "closed"])
  assert.doesNotMatch(shown, /github\.com\/acme\.png/)
  assert.match(shown, /role="img"[^>]*><title>Merged<\/title>/)
})

test("a pull request GitHub doesn't answer for keeps its avatar, and the answer is kept for later views", async () => {
  github({ 7: { state: "open", draft: false, merged: false } })
  const { html } = await renderMarkdownCached("pr-private.md", async () => `${link(7)} ${link(8)}`)
  const shown = await withPullRequestStates(html)
  assert.deepEqual(states(shown), ["open"])
  assert.equal(shown.match(/github\.com\/acme\.png/g).length, 1, "the private one keeps the avatar")
  await withPullRequestStates(html)
  assert.equal(asked.length, 2, "each pull request is asked for once")
})

test("a link to a pull request elsewhere than GitHub, or to an issue, is left alone", async () => {
  github({})
  const { html } = await renderMarkdownCached(
    "pr-other.md",
    async () => "[a](https://github.com/acme/portal/issues/5) [b](https://gitlab.com/acme/portal/-/merge_requests/5)",
  )
  assert.equal(await withPullRequestStates(html), html)
  assert.deepEqual(asked, [])
})
