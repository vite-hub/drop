import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { frameAllow, previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const source = `# Setup

\`\`\`bash
ssh kiko@kiko-slimbook 'sudo apt install --yes build-essential git curl && git clone https://github.com/example/dotfiles'
\`\`\`
`

// Vitest empties CSS imports, including ?raw, so the frame gets the document's actual styles here.
const styles = (
  await Promise.all(
    ["../../shared/typeset.css", "../../shared/document-shell.css"].map((file) =>
      readFile(new URL(file, import.meta.url), "utf8"),
    ),
  )
).join("\n")

test(
  "a code block shows Comark's Wrap and Copy, with no second copy button over them",
  { timeout: 30000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const { html } = await renderMarkdownCached("code-copy.md", async () => source)
      const escaped = planDocument("markdown", source, false, html)
        .replace("</head>", `<style>${styles}</style></head>`)
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url())
        if (url.hostname !== "drop.test" || url.pathname !== "/") return route.abort()
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
          <iframe allow="${frameAllow("markdown")}" sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}"></iframe>
          <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });</script>`,
        })
      })
      await page.goto("https://drop.test/")
      await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
      const frame = page.frames()[1]
      await frame.waitForSelector("[data-code-ready] .ck > .ck-bar > .ck-copy")
      await frame.hover(".ck > pre")
      await frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

      const shown = await frame.evaluate(() => {
        const bar = document.querySelector(".ck > .ck-bar")
        const hit = (button) => {
          const r = button.getBoundingClientRect()
          return button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        }
        const marks = document.querySelector("drop-comments")?.shadowRoot
        return {
          buttons: [...bar.querySelectorAll(":scope > button")].map((button) => button.className),
          reachable: [...bar.querySelectorAll(":scope > button")].map(hit),
          dropChips: marks ? marks.querySelectorAll(".cp").length : 0,
        }
      })
      assert.ok(
        shown.buttons.some((name) => name.includes("ck-wrap")),
        shown.buttons.join(),
      )
      assert.ok(
        shown.buttons.some((name) => name.includes("ck-copy")),
        shown.buttons.join(),
      )
      assert.equal(shown.dropChips, 0)
      assert.deepEqual(new Set(shown.reachable), new Set([true]))
    } finally {
      await browser.close()
    }
  },
)
