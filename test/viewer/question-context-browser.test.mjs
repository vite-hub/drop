import assert from "node:assert/strict"
import { chromium } from "playwright"
import { beforeEach, test } from "vite-plus/test"
import { placeQuestions } from "../../server/utils/doc-questions.ts"
import { planDocument } from "../../shared/documents.ts"
import { parseFrameMessage } from "../../shared/frame-messages.ts"
import { migrate, reset } from "../cost/harness.mjs"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

migrate()
beforeEach(reset)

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
  const ids = [...source.matchAll(/::poll\{#([\w-]+)\}\n(.+)/g)].map(([, id, question]) => ({
    id,
    question,
    options: [{ title: "Yes" }, { title: "No" }],
  }))
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: "reduce" })
  await page.route("**/*", (route) => route.abort())
  await page.setContent(planDocument("markdown", source, false, placeQuestions(html, ids)))
  const ask = async (id, scroll = true) => {
    await page.evaluate(
      ([id, scroll]) => postMessage({ __drop: true, type: "question-context", id, scroll }, "*"),
      [id, scroll],
    )
    await page.waitForTimeout(700)
    return page.evaluate(() => {
      const mark = document.querySelector("[data-question-part]")?.getBoundingClientRect()
      const covered = (selector, text) => {
        const el = [...document.querySelectorAll(selector)].find((node) => node.textContent.trim() === text)
        return Boolean(el?.closest("[data-question-part]"))
      }
      return {
        mark: mark && { top: mark.top, bottom: mark.bottom },
        scrollY,
        dimmed: getComputedStyle(document.querySelector(".typeset > p")).opacity < 1,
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
    assert.ok(declines.scrollY > 0 && declines.mark.top >= -1, "the doc scrolled to the part")
    assert.ok(declines.dimmed, "the rest of the doc dims")
    assert.deepEqual(declines.current, ["declines"], "the question's row in the doc shows it is open")

    const copy = await ask("copy")
    assert.deepEqual(
      [copy.mark.top + copy.scrollY, copy.mark.bottom + copy.scrollY],
      [declines.mark.top + declines.scrollY, declines.mark.bottom + declines.scrollY],
      "two polls in a row ask about the same part",
    )
    assert.deepEqual(copy.current, ["copy"])

    const layout = await ask("layout")
    assert.ok(layout.covers.layout && !layout.covers.failed, "another question moves the mark")
    assert.ok(layout.scrollY < declines.scrollY, "and scrolls back up to its part")

    const ship = await ask("ship")
    assert.ok(ship.covers.open, "a poll at the end under its own heading marks that heading")
    assert.ok(!ship.dimmed, "it asks about the whole drop, so nothing dims")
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

test("the inline poll reuses the rendered choices, shares drafts and follows the viewer's saved answer", async () => {
  const { browser, page } = await open(SECTIONS)
  try {
    page.setDefaultTimeout(3000)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      window.events = []
      addEventListener("message", ({ data }) => {
        if (data?.type === "question" || data?.type === "question-input") window.events.push(data)
      })
    })
    const post = (message) => page.evaluate((m) => postMessage({ __drop: true, ...m }, "*"), message)
    const show = (id) => post({ type: "question-context", id, inline: true, scroll: false })
    const state = (writable, item) =>
      post({ type: "question-state", version: 3, writable, items: [{ id: "layout", ...item }, { id: "declines" }] })
    const first = page.locator('[data-question="layout"]')
    const body = page.locator("#drop-options-0")
    const field = body.locator("textarea")
    const last = () => page.evaluate(() => window.events.at(-1))
    await first.click()
    await page.waitForFunction(() => window.events.length)
    assert.equal((await last()).inline, true)
    const y = (await first.boundingBox()).y
    await state(false, {})
    await show("layout")
    await field.waitFor()
    assert.equal((await first.boundingBox()).y, y)
    assert.equal(await field.getAttribute("readonly"), "")
    assert.equal(await body.locator("input").first().isDisabled(), true)
    await state(true, { draft: "Keep it" })
    await page.waitForFunction(() => document.querySelector("#drop-options-0 textarea").value === "Keep it")
    await field.fill("Only on desktop")
    await field.press("Enter")
    await page.waitForFunction(() => window.events.at(-1)?.action === "answer")
    assert.deepEqual(await last(), {
      __drop: true,
      type: "question-input",
      id: "layout",
      version: 3,
      action: "answer",
      value: "Only on desktop",
    })
    assert.deepEqual(parseFrameMessage(await last()), {
      type: "question-input",
      id: "layout",
      version: 3,
      action: "answer",
      value: "Only on desktop",
    })
    assert.equal(parseFrameMessage({ ...(await last()), value: -1 }), null)
    await state(false, { answered: true, summary: "Only on desktop" })
    await page.waitForFunction(() => document.querySelector("#drop-options-0 textarea").readOnly)
    await state(true, { answered: true, summary: "Only on desktop" })
    await page.waitForFunction(() => !document.querySelector("#drop-options-0 textarea").readOnly)
    assert.equal(await field.inputValue(), "Only on desktop")
    assert.equal(await body.getByRole("button").isDisabled(), true)
    await body.locator(".cqz-label").last().click()
    await page.waitForFunction(() => window.events.at(-1)?.value === 1)
    await state(true, { answered: true, summary: "No", choice: 1 })
    await show("declines")
    await page.waitForSelector('[data-question="declines"][aria-expanded=true]')
    assert.equal(await first.getAttribute("aria-expanded"), "false")
    assert.equal(await body.locator("input").last().isChecked(), true)
    assert.equal(await field.inputValue(), "")
    assert.equal(await page.locator(".drop-recap").first().innerText(), "No")
    assert.equal(await first.evaluate((el) => el.hasAttribute("data-answered")), true)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await show("ship")
    await page.waitForFunction(() => window.events.at(-1)?.id === "ship")
    assert.equal((await last()).type, "question")
  } finally {
    await browser.close()
  }
}, 30_000)
