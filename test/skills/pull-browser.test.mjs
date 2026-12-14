import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { chromium } from "playwright"
import { toResponse } from "vite-hub/server"
import { beforeEach, test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { renderMarkdownCached } from "../../server/utils/markdown-document.ts"
import { event, insertDrop, migrate, objects, reset } from "../cost/harness.mjs"

const { default: markdownDocument } = await import("../../server/middleware/1.markdown-documents.ts")

migrate()
beforeEach(reset)

// One `::pull` changing each `[path, line]`: a scope of the pull shows its first file until the reader picks another.
const diffFence = (...files) => `\`\`\`\`diff
${files.map(([path, line]) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-before\n+${line}`).join("\n")}
\`\`\`\``
const pull = (...files) => `::pull\n${diffFence(...files)}\n::`

test("a saved comment's card follows the file its pull shows, and focusing it shows its file", async () => {
  const quote = "the saved comment target"
  const source = `${pull(["first.txt", "the first change"], ["second.txt", quote])}\n\n${pull(["third.txt", "another change"])}`
  const { html } = await renderMarkdownCached("pull-comment.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(
      `<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}" style="width:100%;height:800px"></iframe>`,
    )
    const frame = page.frameLocator("iframe")
    const target = 'details.cd-pull-file[data-path="second.txt"] tr.cd-add'
    const line = frame.locator(target)
    const card = frame.locator('drop-comments .rail .g[data-id="c1"] .cr-card')
    const send = (message) =>
      page.evaluate((message) => frames[0].postMessage({ __drop: true, ...message }, "*"), message)
    await frame.locator("html[data-browser-ready]").waitFor({ state: "attached" })
    const pulls = frame.locator("details.cd-pull")
    assert.equal(await pulls.count(), 2)
    await pulls.first().locator("summary").first().click()
    assert.equal(await line.locator("xpath=ancestor::details[@data-panel]").getAttribute("data-inactive"), "")
    await send({
      type: "markers",
      markers: [
        { id: "c1", n: 1, kind: "text", selector: target, quote, author: "Reader", body: "Comment", replies: 0 },
      ],
    })

    // Both files are as tall, so only the change of file says to place the cards again.
    await frame.locator('a[data-file="second.txt"]').click()
    await card.waitFor({ state: "visible", timeout: 4000 })
    await frame.locator('a[data-file="first.txt"]').click()
    await line.waitFor({ state: "hidden", timeout: 4000 })
    await card.waitFor({ state: "detached", timeout: 4000 })

    // The comment list focuses a comment in a hidden file, of a closed pull: its file shows.
    await pulls.first().locator("summary").first().click()
    await send({ type: "focus", id: "c1" })
    await line.waitFor({ state: "visible", timeout: 4000 })
    assert.equal(await frame.locator('a[data-file="second.txt"]').getAttribute("aria-current"), "page")
    assert.equal(await pulls.last().getAttribute("open"), null)
  } finally {
    await browser.close()
  }
})

test("focusing a comment on scope prose opens its pull without changing the selected file", async () => {
  const quote = "Why these files changed."
  const diff = diffFence(["first.txt", "the first change"], ["second.txt", "the second change"])
  const source = `::pull\n:::scope{title="Update files"}\n${quote}\n${diff}\n:::\n::`
  const { html } = await renderMarkdownCached("pull-scope-comment.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(`<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}"></iframe>`)
    const frame = page.frameLocator("iframe")
    const selector = ".cd-scope-summary p"
    const prose = frame.locator(selector)
    const selectedFile = frame.locator('a[data-file="first.txt"]')
    await frame.locator("html[data-browser-ready]").waitFor({ state: "attached" })
    assert.equal(await prose.textContent(), quote)
    assert.equal(await prose.isVisible(), false)
    assert.equal(await selectedFile.getAttribute("aria-current"), "page")
    await page.evaluate(
      ({ selector, quote }) => {
        frames[0].postMessage(
          {
            __drop: true,
            type: "markers",
            markers: [{ id: "c1", n: 1, kind: "text", selector, quote, author: "Reader", body: "Comment", replies: 0 }],
          },
          "*",
        )
        frames[0].postMessage({ __drop: true, type: "focus", id: "c1" }, "*")
      },
      { selector, quote },
    )
    await prose.waitFor({ state: "visible", timeout: 4000 })
    assert.equal(await selectedFile.getAttribute("aria-current"), "page")
  } finally {
    await browser.close()
  }
})

const files = "::files\n```text [first.txt]\nfirst file\n```\n\n```text [second.txt]\nsecond file\n```\n::"

async function directMarkdown(source) {
  const key = "00000000-0000-4000-8000-000000000002.md"
  const path = `/f/${key}`
  insertDrop("doc", { blob_key: key })
  objects.set(key, { body: new Blob([source]) })
  const request = event(path)
  const response = await toResponse(await markdownDocument(request), request)
  assert.equal(response.status, 200)
  return { path, headers: Object.fromEntries(response.headers), body: await response.text() }
}

test("the ::files runtime hash is in the direct Markdown script policy", async () => {
  const { headers, body } = await directMarkdown(files)
  const script = body.match(/<style data-comark-files>[\s\S]*?<\/style><script>([\s\S]+?)<\/script>/)?.[1]
  assert.ok(script, "the rendered document includes the ::files runtime")
  const policy = headers["content-security-policy"].match(/script-src[^;]+/)[0]
  assert.ok(policy.includes(`'sha256-${createHash("sha256").update(script).digest("base64")}'`))
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/)
})

// The browser's script is inline, so the CSP of a direct Markdown file must carry its hash: without it, every file
// of the scope stays stacked and the page reports a violation.
test.each([
  {
    block: "pull",
    source: pull(["first.txt", "the first change"], ["second.txt", "the second change"]),
    panel: ".cd-pull-file",
  },
  { block: "files", source: files, panel: ".cfs-panel" },
])("::$block switches visible files under the CSP of a direct Markdown file", async ({ block, source, panel }) => {
  const { path, headers, body } = await directMarkdown(source)
  const server = createServer((req, res) => {
    res.writeHead(req.url === path ? 200 : 404, req.url === path ? headers : undefined)
    res.end(req.url === path ? body : undefined)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  let browser
  try {
    browser = await chromium.launch()
    const tab = await browser.newPage()
    await tab.addInitScript(() => {
      window.cspViolations = []
      document.addEventListener("securitypolicyviolation", (event) => window.cspViolations.push(event.sample))
    })
    await tab.goto(`http://127.0.0.1:${server.address().port}${path}`)
    if (block === "pull") await tab.locator("details.cd-pull > summary").click()
    const first = tab.locator(`${panel}[data-path="first.txt"]`)
    const second = tab.locator(`${panel}[data-path="second.txt"]`)
    await first.waitFor({ state: "visible", timeout: 3000 })
    await second.waitFor({ state: "attached", timeout: 3000 })
    await second.waitFor({ state: "hidden", timeout: 3000 })
    assert.deepEqual(await tab.evaluate(() => window.cspViolations), [])
    assert.equal(await tab.evaluate(() => document.documentElement.hasAttribute("data-browser-ready")), true)
    await tab.getByRole("link", { name: /second\.txt/ }).click()
    await second.waitFor({ state: "visible", timeout: 3000 })
    await first.waitFor({ state: "hidden", timeout: 3000 })
  } finally {
    await browser?.close()
    server.close()
  }
})

// A comment on a diff line is saved as a selector that ends at its file's id. `pull-0.14.6.html` is the same pull as
// Drop rendered it with comark-ui 0.14.6, before the file browser, so each line's selector must find the same line now.
test("pins saved on a pull's lines before the comark-ui upgrade find the same lines", async () => {
  const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8")
  const { html } = await renderMarkdownCached("pull-old-pins.md", async () => fixture("pull-0.14.6.md"))
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const rowsOf = (markup) =>
      page.evaluate((markup) => {
        document.body.innerHTML = markup
        const rows = {}
        for (const file of document.querySelectorAll('details[id^="cd-"][id*="xfile"]')) {
          file.querySelectorAll(":scope > div > table > tbody > tr").forEach((row, at) => {
            const selector = `#${file.id} > div > table > tbody > tr:nth-of-type(${at + 1})`
            const line = document.querySelector(selector)
            rows[selector] = [line?.dataset.old, line?.dataset.new, line?.textContent]
          })
        }
        return rows
      }, markup)
    const before = await rowsOf(fixture("pull-0.14.6.html"))
    const after = await rowsOf(html)
    assert.equal(Object.keys(before).length, 27)
    assert.deepEqual(after, before)
    assert.deepEqual(before["#cd-1xfile3 > div > table > tbody > tr:nth-of-type(12)"], [
      undefined,
      "10",
      "+export const limit10 = 100",
    ])
  } finally {
    await browser.close()
  }
})

test("Export as PDF shows folded pull lines, and files the browser hides, and preserves disclosure state", async () => {
  const quote = "the change to print"
  const source = `${pull(["shown.txt", "the file shown"], ["first.txt", quote])}\n\n${pull(["second.txt", "another change"])}`
  const { html } = await renderMarkdownCached("pull-print.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(`<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}"></iframe>`)
    const frame = page.frameLocator("iframe")
    const line = frame.locator('details.cd-pull-file[data-path="first.txt"] tr.cd-add')
    const pulls = frame.locator("details.cd-pull")
    const file = line.locator("xpath=ancestor::details[contains(@class, 'cd-pull-file')]")
    await file.evaluate((details) => {
      details.open = false
    })
    await pulls.last().evaluate((details) => {
      details.open = true
    })
    assert.equal(await pulls.first().getAttribute("open"), null)
    assert.equal(await line.evaluate((row) => row.checkVisibility()), false)
    // The browser shows a scope's every file in print; beforeprint runs before the print styles apply.
    await page.emulateMedia({ media: "print" })
    await line.evaluate((row) => {
      addEventListener("beforeprint", () => {
        row.dataset.printed = row.checkVisibility() ? row.textContent : "hidden"
      })
      addEventListener("afterprint", () => {
        row.dataset.printDone = ""
      })
    })
    await page.evaluate(() => frames[0].postMessage({ __drop: true, type: "print", title: "Pull" }, "*"))
    await frame.locator("[data-print-done]").waitFor({ state: "attached" })
    assert.ok((await line.getAttribute("data-printed")).includes(quote), "the diff line should be visible in print")
    assert.equal(await pulls.first().getAttribute("open"), null)
    assert.equal(await file.getAttribute("open"), null)
    assert.equal(await pulls.last().getAttribute("open"), "")
  } finally {
    await browser.close()
  }
})

// The page's grain runs under the whole pull, its code included, and the pull takes the room beside the text: centered
// with no comments, and on the left when the comments' margin holds the right, with the doc moved right so the pull and
// the cards sit as far from either edge, and each card still level with its line.
test("a pull sits on the page and grows past the text column", async () => {
  const source = `# Retry failed uploads\n\n${pull(["src/upload.ts", "the first change"], ["src/retry.ts", "the second change"])}`
  const { html } = await renderMarkdownCached("pull-wide.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 860 } })
    const document = planDocument("markdown", source, true, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(
      `<style>body{margin:0}</style><iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}" style="border:0;width:100%;height:860px"></iframe>`,
    )
    const frame = page.frameLocator("iframe")
    await frame.locator("html[data-browser-ready]").waitFor({ state: "attached" })
    await frame.locator("details.cd-pull > summary").click()
    const layout = () =>
      frame.locator("article.typeset").evaluate((article) => {
        const style = getComputedStyle(article)
        const left = article.getBoundingClientRect().left + parseFloat(style.paddingLeft)
        const column = {
          left,
          right: left + article.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        }
        const box = article.querySelector(".cd-pull").getBoundingClientRect()
        const title = article.querySelector("h1").getBoundingClientRect().left
        return { column, title, width: innerWidth, pull: { left: box.left, right: box.right } }
      })

    const fills = await frame.locator("details.cd-pull").evaluate((pull) =>
      [pull, ...pull.querySelectorAll(".cd-pull-body, .cd-pull-file:not([data-inactive])")].map((element) => {
        const { backgroundColor, backgroundImage } = getComputedStyle(element)
        return `${element.className} ${backgroundColor} ${backgroundImage}`
      }),
    )
    assert.deepEqual(fills, [
      "cd-pull rgba(0, 0, 0, 0) none",
      "cd-pull-body rgba(0, 0, 0, 0) none",
      "cd-pull-file rgba(0, 0, 0, 0) none",
    ])

    const alone = await layout()
    assert.ok(alone.pull.right - alone.pull.left > alone.column.right - alone.column.left + 200, JSON.stringify(alone))
    assert.ok(Math.abs(alone.pull.left + alone.pull.right - alone.column.left - alone.column.right) < 2, "centered")

    const selector = 'details.cd-pull-file[data-path="src/upload.ts"] tr.cd-add'
    await page.evaluate((selector) => {
      const marker = {
        id: "c1",
        n: 1,
        kind: "text",
        selector,
        quote: "the first change",
        author: "Reader",
        body: "Comment",
        replies: 0,
      }
      frames[0].postMessage({ __drop: true, type: "markers", markers: [marker] }, "*")
    }, selector)
    const card = frame.locator('drop-comments .rail .g[data-id="c1"] .cr-card')
    await card.waitFor({ state: "visible", timeout: 4000 })
    const beside = await layout()
    const cardBox = await card.boundingBox()
    const lineBox = await frame.locator(selector).boundingBox()
    const report = JSON.stringify({ beside, cardBox, lineBox })
    assert.ok(beside.pull.left < beside.column.left - 100 && beside.pull.left >= 24, report)
    assert.ok(beside.pull.right <= beside.column.right + 1 && beside.pull.right <= cardBox.x, report)
    assert.ok(Math.abs(beside.pull.left - (beside.width - cardBox.x - cardBox.width)) < 2, report)
    assert.ok(Math.abs(beside.title - beside.column.left) < 1, report)
    assert.ok(Math.abs(cardBox.y - lineBox.y) < 16, report)

    await page.emulateMedia({ media: "print" })
    assert.equal(await frame.locator("html").getAttribute("data-drop-rail"), "open")
    const printed = await layout()
    assert.ok(Math.abs(printed.pull.left - printed.column.left) < 1, JSON.stringify(printed))
    assert.ok(Math.abs(printed.pull.right - printed.column.right) < 1, JSON.stringify(printed))
    assert.equal(await frame.locator("article.typeset").evaluate((article) => getComputedStyle(article).left), "auto")
  } finally {
    await browser.close()
  }
})

test("a file browser sits on the page, flows at full height, and grows past the text column", async () => {
  const longLines = Array.from({ length: 80 }, (_, index) => `Paragraph ${index + 1} of the prototype copy.`).join(
    "\n\n",
  )
  const source = [
    "# Landing page steps",
    "",
    '::files{title="content/landing/ (Steps 1-7)"}',
    "````md [pages/homepage/prototype.md] # Step 7",
    "# Prototype: homepage",
    "",
    longLines,
    "````",
    "",
    "```md [research/data/competitor-reviews.md]",
    "# Competitor reviews",
    "",
    "Second file content.",
    "```",
    "::",
    "",
    Array.from({ length: 70 }, (_, index) => `Paragraph ${index + 1} after the file browser.`).join("\n\n"),
  ].join("\n")
  const { html } = await renderMarkdownCached("files-wide.md", async () => source)
  assert.match(html, /<div class="cfs"[^>]* data-wide/)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 860 } })
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(
      `<style>body{margin:0}</style><iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}" style="border:0;width:100%;height:860px"></iframe>`,
    )
    const frame = page.frameLocator("iframe")
    await frame.locator("html[data-browser-ready]").waitFor({ state: "attached" })

    const layout = () =>
      frame.locator("article.typeset").evaluate((article) => {
        const style = getComputedStyle(article)
        const left = article.getBoundingClientRect().left + parseFloat(style.paddingLeft)
        const column = {
          left,
          right: left + article.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        }
        const cfs = article.querySelector(".cfs")
        const box = cfs.getBoundingClientRect()
        const heading = cfs.querySelector(".cfs-heading").getBoundingClientRect()
        const count = cfs.querySelector(".cfs-count").getBoundingClientRect()
        const tree = cfs.querySelector(".cfs-tree").getBoundingClientRect()
        const panel = cfs.querySelector(".cfs-panel:not([data-inactive])").getBoundingClientRect()
        const title = article.querySelector("h1").getBoundingClientRect().left
        return {
          column,
          title,
          width: innerWidth,
          files: {
            left: box.left,
            right: box.right,
            headingLeft: heading.left,
            headingRight: heading.right,
            countLeft: count.left,
            treeWidth: tree.width,
            panelHeight: panel.height,
          },
        }
      })

    const fills = await frame.locator(".cfs").evaluate((cfs) =>
      [cfs, cfs.querySelector(".cfs-tree"), cfs.querySelector(".cfs-panel:not([data-inactive])")].map((element) => {
        const { backgroundColor, backgroundImage } = getComputedStyle(element)
        return `${element.className} ${backgroundColor} ${backgroundImage}`
      }),
    )
    assert.deepEqual(fills, [
      "cfs rgba(0, 0, 0, 0) none",
      "cfs-tree rgba(0, 0, 0, 0) none",
      "cfs-panel rgba(0, 0, 0, 0) none",
    ])

    const alone = await layout()
    assert.ok(
      alone.files.right - alone.files.left > alone.column.right - alone.column.left + 200,
      JSON.stringify(alone),
    )
    assert.ok(Math.abs(alone.files.left + alone.files.right - alone.column.left - alone.column.right) < 2, "centered")
    assert.ok(Math.abs(alone.files.headingLeft - alone.files.left) < 1, JSON.stringify(alone))
    assert.ok(
      alone.files.countLeft - alone.files.headingRight >= 6 && alone.files.countLeft - alone.files.headingRight <= 12,
      JSON.stringify(alone),
    )
    assert.ok(alone.files.treeWidth >= 238 && alone.files.treeWidth <= 260, JSON.stringify(alone))
    assert.ok(alone.files.panelHeight > 900, JSON.stringify(alone))

    const selector = '.cfs-panel[data-path="pages/homepage/prototype.md"] .cfs-prose p'
    await page.evaluate((selector) => {
      const marker = {
        id: "c1",
        n: 1,
        kind: "text",
        selector,
        quote: "Paragraph 1 of the prototype copy.",
        author: "Reader",
        body: "Comment",
        replies: 0,
      }
      frames[0].postMessage({ __drop: true, type: "markers", markers: [marker] }, "*")
    }, selector)
    const card = frame.locator('drop-comments .rail .g[data-id="c1"] .cr-card')
    await card.waitFor({ state: "visible", timeout: 4000 })
    const beside = await layout()
    const cardBox = await card.boundingBox()
    const lineBox = await frame.locator(selector).first().boundingBox()
    const report = JSON.stringify({ beside, cardBox, lineBox })
    assert.ok(beside.files.left < beside.column.left - 100 && beside.files.left >= 24, report)
    assert.ok(beside.files.right <= beside.column.right + 1 && beside.files.right <= cardBox.x, report)
    assert.ok(Math.abs(beside.files.left - (beside.width - cardBox.x - cardBox.width)) < 2, report)
    assert.ok(Math.abs(beside.title - beside.column.left) < 1, report)
    assert.ok(Math.abs(cardBox.y - lineBox.y) < 16, report)

    await page.emulateMedia({ media: "print" })
    assert.equal(await frame.locator("html").getAttribute("data-drop-rail"), "open")
    const printed = await layout()
    assert.ok(Math.abs(printed.files.left - printed.column.left) < 1, JSON.stringify(printed))
    assert.ok(Math.abs(printed.files.right - printed.column.right) < 1, JSON.stringify(printed))
    assert.equal(await frame.locator("article.typeset").evaluate((article) => getComputedStyle(article).left), "auto")
    const printedPanels = await frame
      .locator(".cfs-panel")
      .evaluateAll((panels) => panels.map((panel) => getComputedStyle(panel).display !== "none"))
    assert.deepEqual(printedPanels, [true, true])

    await page.emulateMedia({ media: "screen" })
    const root = frame.locator("html")
    await root.evaluate(() => scrollTo(0, 1300))
    assert.ok((await root.evaluate(() => scrollY)) >= 1300)
    const second = frame.locator('.cfs-tree a[title="research/data/competitor-reviews.md"]')
    const linkBox = await second.boundingBox()
    assert.ok(linkBox && linkBox.y >= 0 && linkBox.y + linkBox.height <= 860, JSON.stringify(linkBox))
    await second.click()
    assert.equal(await second.getAttribute("aria-current"), "page")
    const heading = frame.getByRole("heading", { name: "Competitor reviews" })
    const headingBox = await heading.boundingBox()
    assert.ok(headingBox && headingBox.y >= 0 && headingBox.y + headingBox.height <= 860, JSON.stringify(headingBox))
  } finally {
    await browser.close()
  }
})
