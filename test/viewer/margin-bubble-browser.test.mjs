import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium, firefox } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"

// Vitest reads CSS `?raw` imports as empty strings, so the frame gets the real stylesheets the way the app builds them.
const css = (name) => readFile(new URL(`../../shared/${name}`, import.meta.url), "utf8")
const [typeset, shell, theme] = await Promise.all(["typeset.css", "document-shell.css", "theme.css"].map(css))
const claude = await readFile(new URL("../../public/agents/claude.svg", import.meta.url), "utf8")
const FONTS =
  '@import url("https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap");'

const html = `<h1>Lund</h1>
<p>I launched Formula 100, a Spanish course based on the method I used to learn Swedish.</p>
<p>In October 2026, I emailed 40 small local firms offering to build them a prototype.</p>`
const marker = (id, extra) => ({
  id,
  n: Number(id.slice(1)),
  kind: "text",
  selector: "body",
  ox: 0,
  oy: 0,
  ow: 0,
  oh: 0,
  label: "p",
  resolved: false,
  earlier: false,
  author: "Max",
  image: null,
  body: "A comment.",
  replies: 0,
  ...extra,
})
const markers = [
  // Answered by an agent: its face takes the count's place in the bubble.
  marker("c1", {
    quote: "I launched Formula 100,",
    replies: 1,
    repliers: [{ name: "Claude Code", image: "https://drop.test/agents/claude.svg" }],
    answered: 1,
  }),
  marker("c2", { quote: "40 small local firms" }),
  // An area, as an image comment is: the page re-lays out comments when it changes on its own.
  { ...marker("c3", {}), kind: "area", selector: "h1", quote: null, ow: 1000, oh: 1000 },
]

async function open(browser) {
  const document = planDocument("markdown", "", false, html).replace(FONTS, `${typeset}${shell}</style><style>${theme}`)
  const escaped = document.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  // Max's screen: a laptop at 2x, where Firefox drew the face below the bubble's middle.
  const context = await browser.newContext({ viewport: { width: 1325, height: 900 }, deviceScaleFactor: 2 })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test") return route.abort()
    if (url.pathname === "/agents/claude.svg") return route.fulfill({ contentType: "image/svg+xml", body: claude })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
        <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
        <script>addEventListener("message", (e) => {
          if (e.data?.__drop && e.data.type === "ready") e.source.postMessage({ __drop: true, type: "markers", markers: ${JSON.stringify(markers)} }, "*");
        });</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  const frame = page.frames()[1]
  await frame.waitForFunction(() => document.querySelector('drop-bubble[data-id="c1"] .chip img'))
  await frame.evaluate(() => document.fonts.ready)
  return { page, frame }
}

for (const engine of [chromium, firefox]) {
  test(`${engine.name()}: a bubble shows Drop's comment icon, centers its face, and stays put under a resting pointer`, async () => {
    const browser = await engine.launch()
    try {
      const { page, frame } = await open(browser)
      const bubble = await frame.evaluate(() => {
        const el = document.querySelector('drop-bubble[data-id="c1"]')
        const box = (node) => node.getBoundingClientRect().toJSON()
        return {
          pill: box(el.querySelector(".pl")),
          chip: box(el.querySelector(".chip")),
          icon: [...el.querySelectorAll(".pl svg path")].map((path) => path.getAttribute("d")).join(""),
        }
      })
      // The face sits in the middle of the pill, not above or below it.
      const middle = (box) => box.y + box.height / 2
      assert.ok(Math.abs(middle(bubble.chip) - middle(bubble.pill)) <= 0.5, JSON.stringify(bubble))
      // Drop's one comment icon, the bubble with two lines (COMMENT_ICON), not the package's plain speech bubble.
      assert.match(bubble.icon, /M104 108h60M104 150h28/)

      // Hovering a bubble ends its ring's transition; that mustn't draw the bubbles again, or the next one starts.
      await frame.evaluate(() => {
        window.redrawn = 0
        new MutationObserver((records) => {
          for (const record of records)
            for (const node of record.addedNodes) if (node.localName === "drop-bubble") window.redrawn++
        }).observe(document.body, { childList: true, subtree: true })
      })
      const at = await page.locator("iframe").boundingBox()
      await page.mouse.move(at.x + bubble.pill.x + bubble.pill.width / 2, at.y + bubble.pill.y + bubble.pill.height / 2)
      await page.waitForTimeout(1000)
      assert.equal(await frame.evaluate(() => window.redrawn), 0)
      assert.equal(
        await frame.evaluate(() => document.querySelector('drop-bubble[data-id="c1"]').hasAttribute("data-on")),
        true,
      )
    } finally {
      await browser.close()
    }
  }, 120_000)
}
