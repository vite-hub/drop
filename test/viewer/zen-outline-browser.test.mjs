import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { expect, test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { TYPESET_CSS } from "../../shared/typeset.ts"

const { renderMarkdownCached, withDocProperties } = await import("../../server/utils/markdown-document.ts")
const styles = (
  await Promise.all(
    ["typeset.css", "document-shell.css"].map((file) =>
      readFile(new URL(`../../shared/${file}`, import.meta.url), "utf8"),
    ),
  )
).join("\n")

// Zen mode (the review pill's +, or Z) hides a Markdown doc's outline and gives its column back to wide blocks.
const filler = Array.from({ length: 30 }, (_, i) => `Line ${i} of the plan.`).join("\n\n")
const sections = `## Setup\n\n${filler}\n\n### Keys\n\n${filler}\n\n## Walkthrough\n\n${filler}\n`
const plain = (await renderMarkdownCached("zen-plain", async () => `# Plan\n\n${sections}`)).html
// A compare spreads past the text into the room beside it, so the outline keeps a column of its own there.
const shot = (color) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="320" height="160" fill="${color}"/></svg>`,
  )
const compare = `::compare\n:::screenshot{src="${shot("#ed2020")}" alt="Before" title="Before"}\n:::\n:::screenshot{src="${shot("#2020ed")}" alt="After" title="After"}\n:::\n::`
const wide = (await renderMarkdownCached("zen-compare", async () => `# Plan\n\n${compare}\n\n${sections}`)).html

async function open(browser, body, zen = false, width = 1400) {
  const html = planDocument("markdown", "# Plan", false, body, 0, "readable", zen).replace(
    `<style>${TYPESET_CSS}`,
    () => `<style>${TYPESET_CSS}${styles}`,
  )
  const escaped = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const page = await browser.newPage({ viewport: { width, height: 800 } })
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "drop.test"
      ? route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<style>body{margin:0}</style><iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}" style="width:100%;height:800px;border:0;display:block"></iframe>
            <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
              window.tell = (message) => frames[0].postMessage({ __drop: true, ...message }, "*");</script>`,
        })
      : route.abort(),
  )
  await page.goto("https://drop.test/d/plan")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  return { page, frame: page.frames()[1] }
}

const outline = (frame) => frame.locator(".cto-rail")
const railWidth = (frame) =>
  frame.locator("html").evaluate((root) => parseFloat(getComputedStyle(root).getPropertyValue("--comark-rail-width")))
async function zen(page, frame, on) {
  await page.evaluate((value) => window.tell({ type: "zen", on: value }), on)
  await frame.waitForFunction((value) => document.documentElement.classList.contains("drop-zen") === value, on)
}

test("zen hides a doc's outline, and turning it off brings the outline back", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, plain)
    await outline(frame).waitFor({ state: "visible" })
    await zen(page, frame, true)
    assert.equal(await outline(frame).isVisible(), false)
    await zen(page, frame, false)
    await outline(frame).waitFor({ state: "visible" })
  } finally {
    await browser.close()
  }
})

// The box above the title (label, links, Copy, See more) goes too, and a PDF exported from zen still has it.
test("zen hides a doc's properties box on screen, not in print", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const body = await withDocProperties(plain, { resources: [], updatedAt: Date.UTC(2026, 11, 14) })
    const { page, frame } = await open(browser, body)
    const box = frame.locator("article > dl.cfm")
    await box.waitFor({ state: "visible" })
    const titleTop = () => frame.locator("h1").evaluate((h1) => h1.getBoundingClientRect().top)
    const below = await titleTop()
    await zen(page, frame, true)
    assert.equal(await box.isVisible(), false)
    assert.ok((await titleTop()) < below, "the title moves up into the box's place")
    await page.emulateMedia({ media: "print" })
    assert.equal(await box.isVisible(), true)
    await page.emulateMedia({ media: "screen" })
    await zen(page, frame, false)
    await box.waitFor({ state: "visible" })
  } finally {
    await browser.close()
  }
})

test("the outline's title folds its links away and opens them again", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, plain)
    await outline(frame).waitFor({ state: "visible" })
    const title = outline(frame).locator(":scope > .cto-title")
    const links = outline(frame).locator(":scope > ul")
    await title.click()
    await expect.poll(() => title.getAttribute("aria-expanded")).toBe("false")
    assert.equal(await links.isVisible(), false)
    assert.equal(await title.isVisible(), true)
    await title.click()
    await links.waitFor({ state: "visible" })
    assert.equal(await title.getAttribute("aria-expanded"), "true")
    const asks = await page.evaluate(() => window.posts.filter((m) => m.type.startsWith("draft")).length)
    assert.equal(asks, 0, "a click on the title opens no comment")
  } finally {
    await browser.close()
  }
})

test(
  "a wide doc opened in zen restores its outline and reserved column without a resize",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const normal = await open(browser, wide, false, 1320)
      await outline(normal.frame).waitFor({ state: "visible" })
      await expect.poll(() => railWidth(normal.frame)).toBeGreaterThan(0)
      const reserved = await railWidth(normal.frame)

      const { page, frame } = await open(browser, wide, true, 1320)
      assert.equal(await outline(frame).count(), 1)
      assert.equal(await outline(frame).isVisible(), false)
      assert.equal(await railWidth(frame), 0)
      await zen(page, frame, false)
      await outline(frame).waitFor({ state: "visible", timeout: 5000 })
      await expect.poll(() => railWidth(frame)).toBe(reserved)
    } finally {
      await browser.close()
    }
  },
)
