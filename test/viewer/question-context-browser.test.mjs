import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { placeQuestions } from "../../server/utils/doc-questions.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const poll = (id, question) => `::poll{#${id}}\n${question}\n\n- [ ] Yes\n- [ ] No\n::\n`
const filler = (words) => `${"The plan keeps every field and shows why. ".repeat(words)}\n\n`

const SECTIONS =
  `# Checkout\n\nOne page instead of three.\n\n` +
  `## Layout\n\n${filler(30)}${poll("layout", "Keep the summary sticky?")}\n` +
  `## Payments\n\n${filler(30)}### Failed payments\n\n${filler(12)}` +
  `${poll("declines", "Three declines?")}\n${poll("copy", "Show the bank's reason?")}\n` +
  `## Shipping\n\n${filler(60)}` +
  `## Open questions\n\nThese are about the plan as a whole.\n\n${poll("ship", "Ship on Monday?")}`
async function open(source) {
  const { html } = await renderMarkdownCached(`question-context-${source.length}.md`, async () => source)
  const ids = [...source.matchAll(/::poll\{#([\w-]+)\}\n(.+)/g)].map(([, id, question]) => ({ id, question }))
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
  await page.route("**/*", (route) => route.abort())
  await page.setContent(planDocument("markdown", source, false, placeQuestions(html, ids)))
  const ask = async (id, scroll = true) => {
    await page.evaluate(
      ([id, scroll]) => postMessage({ __drop: true, type: "question-context", id, scroll }, "*"),
      [id, scroll],
    )
    await page.waitForTimeout(700)
    return page.evaluate(() => {
      const mark = document.querySelector(".drop-question-context")?.getBoundingClientRect()
      const covered = (selector, text) => {
        const el = [...document.querySelectorAll(selector)].find((node) => node.textContent.trim() === text)
        const box = el?.getBoundingClientRect()
        return Boolean(mark && box) && box.top >= mark.top && box.bottom <= mark.bottom
      }
      return {
        mark: mark && { top: mark.top, bottom: mark.bottom },
        scrollY,
        current: [...document.querySelectorAll(".drop-questions [data-current]")].map((b) => b.dataset.question),
        covers: {
          failed: covered("h3", "Failed payments"),
          payments: covered("h2", "Payments"),
          layout: covered("h2", "Layout"),
          open: covered("h2", "Open questions"),
        },
      }
    })
  }
  return { browser, page, ask }
}

test("opening a question marks the part of the doc it asks about and scrolls there", async () => {
  const { browser, ask } = await open(SECTIONS)
  try {
    const declines = await ask("declines")
    assert.ok(declines.mark, "the part is marked")
    assert.ok(declines.covers.failed, "the heading above the poll is in the part")
    assert.ok(!declines.covers.payments, "the section around it isn't")
    assert.ok(declines.scrollY > 0 && declines.mark.top >= 0, "the doc scrolled to the part")
    assert.deepEqual(declines.current, ["declines"], "the question's row in the doc shows it is open")

    const copy = await ask("copy")
    assert.deepEqual(copy.mark, declines.mark, "two polls in a row ask about the same part")
    assert.deepEqual(copy.current, ["copy"])

    const layout = await ask("layout")
    assert.ok(layout.covers.layout && !layout.covers.failed, "another question moves the mark")
    assert.ok(layout.scrollY < declines.scrollY, "and scrolls back up to its part")

    const ship = await ask("ship")
    assert.ok(ship.covers.open, "a poll at the end under its own heading marks that heading")
    assert.deepEqual(ship.current, [], "it has no row in the doc")

    const closed = await ask(null)
    assert.equal(closed.mark, undefined, "closing the question clears the mark")
  } finally {
    await browser.close()
  }
}, 30_000)

test.each([
  ["several paragraphs", `${filler(10)}${filler(10)}${filler(10)}`],
  ["a multiline paragraph", filler(20)],
  ["a list", "- Pack the orders\n- Print the labels\n- Book a pickup\n\n"],
])(
  "a whole-drop question after %s scrolls to the top and marks nothing",
  async (_label, content) => {
    const { browser, page, ask } = await open(
      `# Checkout\n\n${filler(50)}## Shipping\n\n${content}${poll("ship", "Ship on Monday?")}`,
    )
    try {
      const start = await page.evaluate(() => {
        scrollTo(0, document.body.scrollHeight)
        return scrollY
      })
      assert.ok(start > 0, "the doc starts scrolled down")
      const ship = await ask("ship")
      assert.equal(ship.mark, undefined)
      assert.equal(ship.scrollY, 0)
    } finally {
      await browser.close()
    }
  },
  30_000,
)

test("a question that is already marked in view doesn't scroll, and one opened without scrolling stays put", async () => {
  const { browser, page, ask } = await open(SECTIONS)
  try {
    const first = await ask("layout")
    const again = await ask("layout")
    assert.equal(again.scrollY, first.scrollY)
    await page.evaluate(() => scrollTo(0, 0))
    const quiet = await ask("ship", false)
    assert.equal(quiet.scrollY, 0)
    assert.ok(quiet.mark, "it is still marked")
  } finally {
    await browser.close()
  }
}, 30_000)
