import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { migrate } from "../cost/harness.mjs"

migrate()
const { renderMarkdownCached, withDocProperties } = await import("../../server/utils/markdown-document.ts")
// Vitest reads CSS `?raw` imports as empty strings, so the frame gets the real stylesheets the way the app builds them.
const styles = (
  await Promise.all(
    ["typeset.css", "document-shell.css", "theme.css"].map((file) =>
      readFile(new URL(`../../shared/${file}`, import.meta.url), "utf8"),
    ),
  )
).join("\n")

const words = "Each paragraph is long enough to wrap onto a second line in the reading column of the doc."
const paragraphs = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}. ${words}`)
// A code block ahead of the rest, so comark writes its code runtime there in every version.
const doc = (list, extra = "") =>
  `# Morph\n\n\`\`\`sh\necho one\n\`\`\`\n\n${list.join("\n\n")}\n\n## Closing\n\nThe end.\n${extra}`
const V1 = doc(paragraphs)
const v2List = [...paragraphs]
v2List[19] = "Paragraph 20 now says something else entirely, which is the change."
v2List.splice(7, 1)
v2List.splice(4, 0, "An inserted paragraph above the reader.\n\n```ts\nconst added = true\n```")
const V2 = doc(v2List)
const V3 = doc(v2List, "\n::drop{link=k7f2q9m4x8wd}\n")

const body = async (key, markdown, updatedAt) =>
  withDocProperties((await renderMarkdownCached(key, async () => markdown)).html, { resources: [], updatedAt })

const text = (id, quote) => ({
  id,
  n: 1,
  kind: "text",
  selector: "body",
  ox: 0,
  oy: 0,
  ow: 0,
  oh: 0,
  quote,
  label: "p",
  resolved: false,
  earlier: false,
  author: "Sara",
  image: null,
  body: "A comment.",
  replies: 0,
})

async function open(browser, html, reducedMotion = "no-preference") {
  const document = planDocument("markdown", "", false, html).replace("</head>", `<style>${styles}</style></head>`)
  const escaped = document.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 }, reducedMotion })
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "drop.test"
      ? route.fulfill({
          contentType: "text/html",
          body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style>
            <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
            <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });</script>`,
        })
      : route.abort(),
  )
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  return { page, frame: page.frames()[1] }
}

const send = (page, message) =>
  page.evaluate((m) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...m }, "*"), message)

async function morph(page, before, html) {
  const from = await page.evaluate(() => window.posts.length)
  await send(page, { type: "morph", before, html })
  await page.waitForFunction((n) => window.posts.slice(n).some((m) => m.type === "morphed"), from)
  return page.evaluate((n) => window.posts.slice(n).find((m) => m.type === "morphed"), from)
}

/** Tags every block, and the paragraph the reader is on scrolls to 120px from the top. */
const prepare = (frame) =>
  frame.evaluate(() => {
    const blocks = [...document.querySelector("article").children]
    blocks.forEach((block, i) => (block.__was = i))
    const reading = blocks.find((block) => block.textContent.startsWith("Paragraph 15."))
    scrollTo({ top: reading.getBoundingClientRect().top + scrollY - 120, behavior: "instant" })
    return reading.getBoundingClientRect().top
  })

test(
  "a new version patches only the blocks it changed, keeps the reading place, and marks what changed",
  { timeout: 90_000 },
  async () => {
    const [one, two] = [await body("morph-v1", V1, 1_700_000_000_000), await body("morph-v2", V2, 1_800_000_000_000)]
    const browser = await chromium.launch()
    try {
      const { page, frame } = await open(browser, one)
      await send(page, { type: "page-link", href: "https://drop.test/d/morphmorph12" })
      await send(page, { type: "markers", markers: [text("gone", "Paragraph 8."), text("kept", "Paragraph 3.")] })
      const top = await prepare(frame)
      await frame.evaluate(() => (window.__mark = 1))

      const reply = await morph(page, one, two)
      assert.deepEqual(reply, { __drop: true, type: "morphed", changed: 3 })
      const after = await frame.evaluate(() => {
        const blocks = [...document.querySelector("article").children]
        const reading = blocks.find((block) => block.textContent.startsWith("Paragraph 15."))
        return {
          mark: window.__mark,
          top: reading.getBoundingClientRect().top,
          changed: [...document.querySelectorAll(".drop-changed")].map((block) =>
            block.textContent.trim().slice(0, 24),
          ),
          fresh: blocks.filter((block) => block.__was === undefined && block.localName !== "style").length,
          text: document.querySelector("article").innerText,
          anchors: [...document.querySelectorAll("a.cl-anchor")].map((a) => a.href),
          copy: Boolean(document.querySelector(".drop-changed .ck-copy")),
        }
      })
      assert.equal(after.mark, 1, "the frame's document is the same one")
      assert.ok(Math.abs(after.top - top) <= 2, `the paragraph being read stays put: ${top}px, then ${after.top}px`)
      assert.deepEqual(after.changed, ["An inserted paragraph ab", "const added = true", "Paragraph 20 now says so"])
      assert.equal(after.fresh, 3, "every other block is the element it was")
      assert.ok(after.text.includes("Paragraph 20 now says something else") && !after.text.includes("Paragraph 8."))
      assert.ok(after.anchors.every((href) => href.startsWith("https://drop.test/d/morphmorph12#")))
      assert.ok(after.copy, "the new code block has comark's copy button")
      await page.waitForFunction(() => window.posts.some((m) => m.type === "unplaced" && m.ids.includes("gone")))
      assert.deepEqual((await page.evaluate(() => window.posts.findLast((m) => m.type === "unplaced"))).ids, ["gone"])

      await frame.waitForFunction(() => !document.querySelector(".drop-changed"), null, { timeout: 3000 })
    } finally {
      await browser.close()
    }
  },
)

test("the changed blocks' tint doesn't animate under reduced motion", { timeout: 60_000 }, async () => {
  const [one, two] = [await body("morph-v1", V1, 1), await body("morph-v2", V2, 1)]
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, one, "reduce")
    await morph(page, one, two)
    const animation = await frame.evaluate(
      () => getComputedStyle(document.querySelector(".drop-changed")).animationName,
    )
    assert.equal(animation, "none")
  } finally {
    await browser.close()
  }
})

test(
  "a block that needs its script to run, or front matter that changed, asks for a reload instead",
  { timeout: 60_000 },
  async () => {
    const two = await body("morph-v2", V2, 1)
    const three = await body("morph-v3", V3, 1)
    const withStatus = await body("morph-v2-status", `---\nstatus: draft\n---\n\n${V2}`, 1)
    const browser = await chromium.launch()
    try {
      const { page, frame } = await open(browser, two)
      const before = await frame.evaluate(() => document.querySelector("article").innerHTML)
      for (const next of [three, withStatus]) {
        assert.deepEqual(await morph(page, two, next), { __drop: true, type: "morphed", fallback: true })
        assert.equal(await frame.evaluate(() => document.querySelector("article").innerHTML), before, "nothing moved")
      }
    } finally {
      await browser.close()
    }
  },
)

test("a morph that makes the doc long English prose offers Shape prose again", { timeout: 60_000 }, async () => {
  const english =
    "The deploy finished at 14:02, but the worker didn't start, because its binding was missing from the new config; however, nobody noticed until 3.5% of requests failed (most of them from the EU region, which still runs the old build)."
  const one = await body("morph-v1", V1, 1)
  const fit = await body("morph-shape", doc([...paragraphs, english]), 1)
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, one)
    const fits = () => page.evaluate(() => window.posts.filter((m) => m.type === "shape-fits").map((m) => m.fits))
    assert.deepEqual(await fits(), [false])
    assert.equal((await morph(page, one, fit)).changed, 1)
    await page.waitForFunction(() => window.posts.filter((m) => m.type === "shape-fits").length === 2)
    assert.deepEqual(await fits(), [false, true])
    await send(page, { type: "shape", on: true })
    await frame.waitForSelector("drop-break", { state: "attached" })
  } finally {
    await browser.close()
  }
})

test("a morph while a zoom dialog is open asks for a reload, so the zoom's source stays in the page", async () => {
  const [one, two] = [await body("morph-v1", V1, 1), await body("morph-v2", V2, 1)]
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, one)
    await frame.evaluate(() => document.body.appendChild(document.createElement("dialog")).showModal())
    assert.deepEqual(await morph(page, one, two), { __drop: true, type: "morphed", fallback: true })
  } finally {
    await browser.close()
  }
})

test("a block added at the top while the reader is at the top shows, instead of landing above the view", async () => {
  const one = await body("morph-top-v1", V1, 1)
  const two = await body("morph-top-v2", `An opening paragraph, new in this version.\n\n${V1}`, 1)
  const browser = await chromium.launch()
  try {
    const { page, frame } = await open(browser, one)
    assert.equal((await morph(page, one, two)).changed, 1)
    const after = await frame.evaluate(() => ({
      y: scrollY,
      top: document.querySelector(".drop-changed").getBoundingClientRect().top,
    }))
    assert.equal(after.y, 0, "the page stays at the top")
    assert.ok(after.top >= 0, `the new block is in view (${after.top}px)`)
  } finally {
    await browser.close()
  }
})
