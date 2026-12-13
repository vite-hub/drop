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
  const writes = () => page.evaluate(() => window.posts.filter((m) => m.type === "draft-write").map((m) => m.write))
  return { page, frame, writes }
}

test("in draft mode a click opens a draft under the paragraph, and ↵ sends its notes with the paragraph's text", async () => {
  const { page, frame, writes } = await open()
  await frame.locator("p", { hasText: "We leave Friday" }).click()
  assert.equal(await frame.locator("[data-draft-composer]").count(), 0, "a click outside draft mode opens nothing")

  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("p", { hasText: "We leave Friday" }).click({ position: { x: 20, y: 5 } })
  const composer = frame.locator("[data-draft-composer] .drop-draft-notes")
  await composer.waitFor()
  assert.equal(
    await frame.evaluate(() => document.querySelector("[data-draft-composer]").previousElementSibling.localName),
    "p",
  )
  assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains("drop-draft-notes")), true)
  await page.keyboard.type("Where do we park?")
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-write"))
  const [write] = await writes()
  assert.deepEqual(write, {
    op: "add",
    anchor: { kind: "block", key: blockKey("We leave Friday after work, see the map."), nth: 0, index: 1, count: 4 },
    notes: "Where do we park?",
  })
  assert.equal(await composer.getAttribute("contenteditable"), "false", "the box locks while Drop saves")

  await page.evaluate(() => window.toFrame({ type: "draft-failed" }))
  await frame.waitForFunction(
    () => document.querySelector("[data-draft-composer] .drop-draft-notes").contentEditable === "plaintext-only",
  )
  await page.close()
})

test("an existing draft's notes are edited in place, Esc puts them back, and Copy prompt still copies", async () => {
  const { page, frame, writes } = await open()
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  const notes = frame.locator("section[data-draft='d1'] .drop-draft-notes")
  await frame.waitForFunction(
    () => document.querySelector("section[data-draft='d1'] .drop-draft-notes").contentEditable === "plaintext-only",
  )
  assert.equal(await notes.locator("strong").innerText(), "quiet")
  assert.equal(await notes.locator("a").getAttribute("href"), "https://example.com/map")
  await notes.click()
  const markdown = "Somewhere **quiet** near [the map](https://example.com/map)."
  assert.equal(await notes.innerText(), markdown)
  await page.keyboard.press("End")
  await page.keyboard.type(" Nobody else")
  await page.keyboard.press("Escape")
  assert.equal(await notes.locator("strong").innerText(), "quiet")
  assert.equal(await notes.locator("a").getAttribute("href"), "https://example.com/map")
  assert.deepEqual(await writes(), [])

  await notes.click()
  await page.keyboard.press("End")
  await page.keyboard.type(" With parking.")
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-write"))
  assert.deepEqual(await writes(), [{ op: "edit", id: "d1", notes: `${markdown} With parking.` }])

  await page.evaluate(() => window.toFrame({ type: "draft-unchanged" }))
  await notes.locator("strong").waitFor()
  assert.equal(await notes.getAttribute("contenteditable"), "plaintext-only")
  await notes.fill("x".repeat(4001))
  await page.keyboard.press("Enter")
  assert.equal(await notes.getAttribute("aria-invalid"), "true")
  assert.equal(await notes.getAttribute("contenteditable"), "plaintext-only")
  assert.equal((await writes()).length, 1)
  await page.keyboard.press("Escape")
  await frame.locator("[data-draft-prompt='d1']").click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-prompt" && m.id === "d1"))
  await page.close()
})

test("an empty draft box closes when it loses focus, and leaving draft mode locks the notes", async () => {
  const { page, frame, writes } = await open()
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("h1").click()
  await frame.locator("[data-draft-composer]").waitFor()
  await page.keyboard.press("Escape")
  assert.equal(await frame.locator("[data-draft-composer]").count(), 0)
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: false }))
  await frame.waitForFunction(
    () => document.querySelector("section[data-draft='d1'] .drop-draft-notes").contentEditable === "false",
  )
  assert.deepEqual(await writes(), [])
  await page.close()
})
