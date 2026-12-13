import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { afterAll, beforeAll, test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { blockKey } from "../../shared/draft-blocks.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const source = `# Weekend trip

We leave Friday after work, see [the map](https://example.com/map).

::draft{#d1 author="Fran"}
Somewhere **quiet** near [the map](https://example.com/map).
::

Packing list comes later.
`

const styles = await readFile(new URL("../../shared/typeset.css", import.meta.url), "utf8")

let browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(() => browser?.close())

async function open() {
  const { html } = await renderMarkdownCached("draft-mode.md", async () => source)
  const escaped = planDocument("markdown", source, false, html)
    .replace("</head>", `<style>${styles}</style></head>`)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test" || url.pathname !== "/") return route.abort()
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}" style="width:100vw;height:100vh;border:0"></iframe>
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
        window.toFrame = (m) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...m }, "*");</script>`,
    })
  })
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  const frame = page.frames()[1]
  const posted = (type) => page.evaluate((kind) => window.posts.filter((m) => m.type === kind), type)
  const nextPost = (type, after) =>
    page
      .waitForFunction(
        ([kind, seen]) =>
          window.posts.filter((m) => m.type === kind).length > seen && window.posts.findLast((m) => m.type === kind),
        [type, after],
      )
      .then((handle) => handle.jsonValue())
  return { page, frame, posted, nextPost }
}

test("in draft mode a click holds a place under the paragraph and tells Drop where its editor goes", async () => {
  const { page, frame, posted, nextPost } = await open()
  await frame.locator("p", { hasText: "We leave Friday" }).click()
  assert.equal(await frame.locator("[data-draft-composer]").count(), 0, "a click outside draft mode opens nothing")

  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("p", { hasText: "We leave Friday" }).click({ position: { x: 20, y: 5 } })
  const opened = await nextPost("draft-open", 0)
  const notes = frame.locator("[data-draft-composer] .drop-draft-notes")
  assert.equal(
    await frame.evaluate(() => document.querySelector("[data-draft-composer]").previousElementSibling.localName),
    "p",
  )
  assert.deepEqual(opened.write, {
    op: "add",
    anchor: { kind: "block", key: blockKey("We leave Friday after work, see the map."), nth: 0, index: 1, count: 4 },
  })
  assert.equal(opened.source, "")
  const box = await notes.evaluate((el) => el.getBoundingClientRect().toJSON())
  assert.deepEqual(
    [opened.rect.left, opened.rect.top, opened.rect.right].map(Math.round),
    [box.left, box.top, box.right].map(Math.round),
  )

  await frame.locator("p", { hasText: "Packing list" }).click()
  assert.equal(await frame.locator("[data-draft-composer]").count(), 1, "a click while a draft is open opens no other")
  assert.equal((await posted("draft-open")).length, 1)

  const rects = (await posted("draft-rect")).length
  await page.evaluate(() => window.toFrame({ type: "draft-size", height: 140 }))
  const moved = await nextPost("draft-rect", rects)
  assert.equal(Math.round(moved.rect.bottom - moved.rect.top), 140, "the box grows to the editor's height")

  await page.evaluate(() => window.toFrame({ type: "draft-close" }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-composer]"))
  await page.close()
})

test("a click on a draft's notes opens them with their Markdown, and Copy prompt still copies", async () => {
  const { page, frame, nextPost } = await open()
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  const notes = frame.locator("section[data-draft='d1'] .drop-draft-notes")
  await notes.click()
  const opened = await nextPost("draft-open", 0)
  assert.deepEqual(opened.write, { op: "edit", id: "d1" })
  assert.equal(opened.source, "Somewhere **quiet** near [the map](https://example.com/map).")
  assert.equal(await frame.locator("section[data-draft='d1'][data-draft-editing]").count(), 1)
  assert.equal(await notes.evaluate((el) => getComputedStyle(el).visibility), "hidden", "Drop's editor takes its place")
  await page.evaluate(() => window.toFrame({ type: "draft-close" }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-editing]"))
  assert.equal(await notes.locator("strong").innerText(), "quiet")

  await frame.locator("section[data-draft='d1'] .drop-draft-tag").click()
  const after = await nextPost("draft-open", 1)
  assert.deepEqual(after.write, { op: "add", anchor: { kind: "draft", id: "d1" } })
  await page.evaluate(() => window.toFrame({ type: "draft-close" }))

  await frame.locator("[data-draft-prompt='d1']").click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-prompt" && m.id === "d1"))
  await page.close()
})

test("the open box reports where it moves as the page scrolls, and leaving draft mode closes it", async () => {
  const { page, frame, nextPost } = await open()
  await page.setViewportSize({ width: 1000, height: 240 })
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("h1").click()
  const opened = await nextPost("draft-open", 0)
  await page.evaluate(() => window.toFrame({ type: "draft-size", height: 400 }))
  await frame.waitForFunction(() => document.documentElement.scrollHeight > innerHeight + 60)
  await frame.evaluate(() => scrollBy(0, 60))
  const moved = await page
    .waitForFunction(
      (top) => window.posts.findLast((m) => m.type === "draft-rect" && m.rect.top < top - 30),
      opened.rect.top,
    )
    .then((handle) => handle.jsonValue())
  assert.equal(Math.round(opened.rect.top - moved.rect.top), 60)

  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: false }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-composer]"))
  await page.close()
})

test("D in the page is Drop's Draft key, and Shift+D its Download key", async () => {
  const { page, frame } = await open()
  await frame.locator("p", { hasText: "Packing list" }).click()
  await page.keyboard.press("d")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "key" && m.key === "d"))
  await page.keyboard.press("Shift+D")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "key" && m.key === "D"))
  assert.equal((await page.evaluate(() => window.posts.filter((m) => m.type === "key" && m.key === "d"))).length, 1)
  await page.close()
})
