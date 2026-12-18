import assert from "node:assert/strict"
import { chromium } from "playwright"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { planDocument } from "../../shared/documents.ts"
import { event, migrate, reset } from "../cost/harness.mjs"

const { withPullRequestStates } = await import("../../server/utils/pull-request-state.ts")
const { renderMarkdownCached, renderMarkdownDocument } = await import("../../server/utils/markdown-document.ts")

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
  assert.match(shown, /<span title="Merged"><svg [^>]*role="img" aria-label="Merged"/)
  assert.doesNotMatch(shown, /<title>/, "the tooltip adds no text to the quote-matching stream")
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

test("repeated links to the same pull request issue only one GitHub fetch and decorate every chip", async () => {
  github({ 99: { state: "open", draft: false, merged: false } })
  const { html } = await renderMarkdownCached(
    "pr-dedup.md",
    async () => `${link(99)} and ${link(99)} and [diff](https://github.com/acme/portal/pull/99/files)`,
  )
  const shown = await withPullRequestStates(html)
  assert.deepEqual(states(shown), ["open", "open", "open"])
  assert.deepEqual(asked, ["/repos/acme/portal/pulls/99"])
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

test("a stale PR state refresh is kept alive by the current request", async () => {
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"))
  github({ 42: { state: "open" } })
  const markdown = async () => link(42)
  const path = "/f/pr-refresh.md"
  const render = (request) => renderMarkdownDocument(markdown, path, "pr-refresh.md", request)
  assert.deepEqual(states(await render()), ["open"])

  vi.setSystemTime(Date.now() + 301_000)
  const request = event(path)
  const background = []
  request.req.waitUntil = (promise) => background.push(promise)
  const fetched = Promise.withResolvers()
  vi.stubGlobal("fetch", () => fetched.promise)
  const stale = await render(request)
  fetched.resolve(Response.json({ state: "closed", merged: true }))

  assert.deepEqual(states(stale), ["open"])
  assert.equal(background.length, 1, "the stale request keeps the still-pending fetch alive")
  await Promise.all(background)
  assert.deepEqual(states(await render()), ["merged"])
})

test("a saved quote spanning a PR chip restores its highlight", async () => {
  github({ 42: { state: "open" } })
  const { html } = await renderMarkdownCached(
    "pr-quote.md",
    async () => "See [PR #42](https://github.com/acme/portal/pull/42) for details.",
  )
  const document = planDocument("markdown", "", false, await withPullRequestStates(html))
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.route("**/*", (route) =>
      route.request().url() === "https://drop.test/"
        ? route.fulfill({ contentType: "text/html", body: document })
        : route.abort(),
    )
    await page.goto("https://drop.test/")
    const quote = await page.locator("article p").evaluate((paragraph) => {
      const range = new Range()
      range.selectNodeContents(paragraph)
      const selection = getSelection()
      selection.addRange(range)
      const quote = selection.toString()
      selection.removeAllRanges()
      return quote
    })
    assert.equal(quote, "See PR #42 for details.")
    await page.evaluate((quote) => {
      const marker = { id: "c1", n: 1, kind: "text", selector: "p", quote, author: "Sara", body: "A comment" }
      window.postMessage({ __drop: true, type: "markers", markers: [marker] }, window.location.origin)
    }, quote)
    await page.waitForFunction(() => CSS.highlights.get("drop-margin")?.size || CSS.highlights.get("vh-comment")?.size)
    const restored = await page.evaluate(() => {
      const highlight = [CSS.highlights.get("drop-margin"), CSS.highlights.get("vh-comment")].find((item) => item?.size)
      const selection = getSelection()
      selection.addRange(highlight.values().next().value)
      const quote = selection.toString()
      selection.removeAllRanges()
      return quote
    })
    assert.equal(restored, quote)
  } finally {
    await browser.close()
  }
})
