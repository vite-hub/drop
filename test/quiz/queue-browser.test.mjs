import assert from "node:assert/strict"
import { chromium } from "playwright"
import { afterAll, beforeAll, test, vi } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const source = `# This week

::queue
:::task{#ENG-101 href="https://example.com/issues/ENG-101"}
### Review the presence PR
The cursor list flickers when two people join at once.

#options
- Merge as is
- Ask for a test first
- Close it

#context
CI is green.
:::

:::task{#reply-42}
### Reply to a question about pricing
> Is there a free tier for small teams?
:::

:::task{#ENG-102}
### Rename the export button
:::
::
`

let browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(() => browser?.close())

async function open(viewport = { width: 1100, height: 760 }, markdown = source, name = "queue.md") {
  const { html } = await renderMarkdownCached(name, async () => markdown)
  vi.stubGlobal("location", { origin: "https://drop.test" })
  const escaped = planDocument("markdown", markdown, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  vi.unstubAllGlobals()
  const page = await browser.newPage({ viewport })
  page.on("pageerror", (error) => console.error("page error", error))
  page.on("console", (message) => message.type() === "error" && console.error("console", message.text()))
  page.setDefaultTimeout(5000)
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test" || url.pathname !== "/") return route.abort()
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      // Drop's side of the relay, as the viewer does it: keep each answer and send the state back.
      body: `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
        <iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}"></iframe>
        <script>
          window.quiz = []; window.answers = {}
          addEventListener("message", (e) => {
            const m = e.data
            if (!String(m?.type).startsWith("comark-quiz:")) return
            window.quiz.push(m)
            if (window.holding) return
            if (m.type === "comark-quiz:answer" && !window.failing) window.answers[m.detail.id] = { choice: m.detail.choice, correct: null, note: m.detail.note }
            e.source.postMessage({ type: "comark-quiz:state", detail: { answers: window.answers, results: {}, voting: { open: true } } }, "*")
          })
        </script>`,
    })
  })
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.quiz.some((m) => m.type === "comark-quiz:ready"))
  const frame = page.frames()[1]
  await frame.waitForFunction(() => !document.documentElement.classList.contains("drop-queue-wait"))
  await page.locator("iframe").focus()
  return { page, frame }
}

const shown = (frame) =>
  frame.evaluate(() => ({
    ids: [...document.querySelectorAll(".drop-task")]
      .filter((task) => task.checkVisibility())
      .map((task) => task.dataset.quizId),
    field: document.querySelector(".dq-field").value,
    typing: document.activeElement === document.querySelector(".dq-field"),
    scrolls: document.scrollingElement.scrollHeight > innerHeight,
  }))
// The answer a key sends up to Drop, once it arrives: postMessage is asynchronous.
async function answerAfter(page, key) {
  const before = await page.evaluate(() => window.quiz.filter((m) => m.type === "comark-quiz:answer").length)
  await page.keyboard.press(key)
  await page.waitForFunction((n) => window.quiz.filter((m) => m.type === "comark-quiz:answer").length > n, before)
  return page.evaluate(() => window.quiz.findLast((m) => m.type === "comark-quiz:answer").detail)
}

test("a queue shows one task with the field focused, and Enter decides it", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  const ready = await page.evaluate(() => window.quiz.find((m) => m.type === "comark-quiz:ready").detail.ids)
  assert.deepEqual(ready, ["ENG-101", "reply-42", "ENG-102"])
  assert.deepEqual(await shown(frame), { ids: ["ENG-101"], field: "", typing: true, scrolls: false })
  assert.equal(
    await frame.locator(".drop-task[data-on] h3 a").getAttribute("href"),
    "https://example.com/issues/ENG-101",
  )
  assert.equal(await frame.locator(".dq-count").textContent(), "1 / 3")
  assert.equal(await frame.locator(".dq-help").isVisible(), false)
  await page.keyboard.press("Control+Shift+Slash")
  assert.equal(await frame.locator(".dq-help").isVisible(), true)
  await page.keyboard.press("Escape")
  assert.equal(await frame.locator(".dq-help").isVisible(), false)
  assert.equal((await shown(frame)).typing, true)

  await page.keyboard.type("test first")
  assert.equal(await frame.locator(".drop-task-options li[data-match]").textContent(), "Ask for a test first")
  // Drop's state can arrive mid-sentence, as the reply to an earlier decision: it keeps what you typed.
  await page.evaluate(() =>
    document
      .querySelector("iframe")
      .contentWindow.postMessage(
        { type: "comark-quiz:state", detail: { answers: {}, results: {}, voting: { open: true } } },
        "*",
      ),
  )
  await frame.waitForTimeout(100)
  assert.equal((await shown(frame)).field, "test first")
  assert.deepEqual(await answerAfter(page, "Enter"), {
    id: "ENG-101",
    kind: "task",
    choice: ["2"],
    correct: null,
    note: "",
  })
  assert.deepEqual((await shown(frame)).ids, ["reply-42"])

  await page.keyboard.type("Yes, up to 3 people")
  assert.deepEqual(await answerAfter(page, "Enter"), {
    id: "reply-42",
    kind: "task",
    choice: ["done"],
    correct: null,
    note: "Yes, up to 3 people",
  })
  assert.deepEqual((await shown(frame)).ids, ["ENG-102"])
  await page.close()
})

test(
  "Esc frees J and K to move, typing goes back to the field, and Ctrl+Z brings a task back",
  { timeout: 30000 },
  async () => {
    const { page, frame } = await open()
    await page.keyboard.type("draft")
    await page.keyboard.press("Escape")
    await page.keyboard.press("j")
    assert.deepEqual(await shown(frame), { ids: ["reply-42"], field: "", typing: false, scrolls: false })
    await page.keyboard.press("k")
    assert.deepEqual(await shown(frame), { ids: ["ENG-101"], field: "draft", typing: false, scrolls: false })
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("3")
    assert.deepEqual(await shown(frame), { ids: ["reply-42"], field: "3", typing: true, scrolls: false })
    await page.keyboard.press("ArrowUp")
    assert.equal((await shown(frame)).ids[0], "ENG-101")

    await frame.locator(".dq-field").fill("2 but add a note on flicker")
    assert.deepEqual(await answerAfter(page, "Enter"), {
      id: "ENG-101",
      kind: "task",
      choice: ["2"],
      correct: null,
      note: "but add a note on flicker",
    })
    // The next task kept its draft, "3", so Ctrl+Z there would undo typing: out of the field, it undoes the decision.
    assert.equal((await shown(frame)).field, "3")
    await page.keyboard.press("Escape")
    assert.deepEqual(await answerAfter(page, "Control+z"), {
      id: "ENG-101",
      kind: "task",
      choice: [],
      correct: null,
      note: "",
    })
    assert.deepEqual(await shown(frame), {
      ids: ["ENG-101"],
      field: "2 but add a note on flicker",
      typing: true,
      scrolls: false,
    })
    await page.close()
  },
)

test(
  "Drop's state hides decided tasks, and the last decision leaves an all-done screen",
  { timeout: 30000 },
  async () => {
    const { page, frame } = await open()
    for (const id of ["ENG-101", "reply-42"])
      await page.evaluate((id) => (window.answers[id] = { choice: ["done"], correct: null, note: "" }), id)
    await page.evaluate(() =>
      document
        .querySelector("iframe")
        .contentWindow.postMessage(
          { type: "comark-quiz:state", detail: { answers: window.answers, results: {}, voting: { open: true } } },
          "*",
        ),
    )
    await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "ENG-102")
    await page.keyboard.press("Enter")
    await frame.waitForFunction(() => document.querySelector(".drop-queue").hasAttribute("data-empty"))
    assert.equal(await frame.locator(".dq-empty strong").textContent(), "All done")
    await page.keyboard.press("Control+z")
    await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "ENG-102")
    await page.close()
  },
)

test(
  "a held Enter decides one task, and a save Drop couldn't keep brings the task back with its reply",
  { timeout: 30000 },
  async () => {
    const { page, frame } = await open()
    await page.keyboard.type("Ship it")
    await page.keyboard.down("Enter")
    await page.keyboard.down("Enter")
    await page.keyboard.up("Enter")
    await frame.waitForTimeout(100)
    const decided = await page.evaluate(() =>
      window.quiz.filter((m) => m.type === "comark-quiz:answer").map((m) => m.detail.id),
    )
    assert.deepEqual(decided, ["ENG-101"])
    assert.deepEqual((await shown(frame)).ids, ["reply-42"])

    await page.evaluate(() => {
      window.answers["ENG-101"] = { choice: [], correct: null, note: "" }
      document
        .querySelector("iframe")
        .contentWindow.postMessage(
          { type: "comark-quiz:state", detail: { answers: window.answers, results: {}, voting: { open: true } } },
          "*",
        )
    })
    await frame.waitForTimeout(100)
    await page.keyboard.press("Escape")
    await page.keyboard.press("k")
    assert.deepEqual(await shown(frame), { ids: ["ENG-101"], field: "Ship it", typing: false, scrolls: false })
    await page.close()
  },
)

test("Ctrl+Z skips a decision Drop couldn't save and undoes the last one it kept", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await answerAfter(page, "Enter")
  await answerAfter(page, "Enter")
  await page.evaluate(() => {
    window.answers["reply-42"] = { choice: [], correct: null, note: "" }
    document
      .querySelector("iframe")
      .contentWindow.postMessage(
        { type: "comark-quiz:state", detail: { answers: window.answers, results: {}, voting: { open: true } } },
        "*",
      )
  })
  await frame.waitForTimeout(100)
  assert.equal((await answerAfter(page, "Control+z")).id, "ENG-101")
  await page.close()
})

test(
  "an image that loads late shrinks to fit, and what still overflows scrolls inside the task",
  { timeout: 30000 },
  async () => {
    const { page, frame } = await open({ width: 390, height: 650 })
    await page.route("https://drop.test/tall.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="2000"/>',
      }),
    )
    await frame.evaluate(() => {
      const image = new Image()
      image.src = "https://drop.test/tall.svg"
      document.querySelector(".drop-task[data-on] .drop-task-body").append(image)
    })
    await frame.waitForFunction(() =>
      document.querySelector(".drop-task[data-on]").style.getPropertyValue("--dq-media"),
    )
    assert.equal(
      await frame.evaluate(() => getComputedStyle(document.querySelector(".drop-task[data-on]")).overflowY),
      "auto",
    )
    assert.equal((await shown(frame)).scrolls, false)
    await page.close()
  },
)

test("an undo Drop couldn't save can be tried again", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await answerAfter(page, "Enter")
  await answerAfter(page, "Enter")
  await page.evaluate(() => (window.failing = true))
  await answerAfter(page, "Control+z")
  await page.evaluate(() => (window.failing = false))
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "ENG-102")
  assert.deepEqual(await answerAfter(page, "Control+z"), {
    id: "reply-42",
    kind: "task",
    choice: [],
    correct: null,
    note: "",
  })
  await page.close()
})

test("two undos that fail out of order still leave Ctrl+Z on the last decision", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await answerAfter(page, "Enter")
  await answerAfter(page, "Enter")
  await page.evaluate(() => (window.holding = true))
  await answerAfter(page, "Control+z")
  await answerAfter(page, "Control+z")
  const state = (answers) =>
    page.evaluate((answers) => {
      document
        .querySelector("iframe")
        .contentWindow.postMessage(
          { type: "comark-quiz:state", detail: { answers, results: {}, voting: { open: true } } },
          "*",
        )
    }, answers)
  const done = { choice: ["done"], correct: null, note: "" }
  const pending = { choice: [], correct: null, note: "" }
  await state({ "ENG-101": done, "reply-42": pending })
  await state({ "ENG-101": done, "reply-42": done })
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "ENG-102")
  await page.evaluate(() => (window.holding = false))
  assert.equal((await answerAfter(page, "Control+z")).id, "reply-42")
  assert.equal((await answerAfter(page, "Control+z")).id, "ENG-101")
  await page.close()
})

test("clicking inside an option's own controls keeps the draft", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await page.keyboard.type("my note")
  await frame.evaluate(() => {
    const details = document.createElement("details")
    details.innerHTML = "<summary>Evidence</summary>CI log"
    document.querySelector(".drop-task[data-on] .drop-task-options li").append(details)
  })
  await frame.locator(".drop-task[data-on] summary").click()
  assert.equal((await shown(frame)).field, "my note")
  await frame
    .locator(".drop-task[data-on] .drop-task-options li")
    .first()
    .click({ position: { x: 5, y: 5 } })
  assert.equal((await shown(frame)).field, "1")
  await page.close()
})

test("a queue with an inline comment still shows its task and field", { timeout: 30000 }, async () => {
  const commented = source.replace(
    "The cursor list flickers",
    'The cursor :comment[list]{by="Ada" note="Which list?"} flickers',
  )
  const { page, frame } = await open(undefined, commented, "queue-comment.md")
  assert.equal(await frame.locator(".typeset > .cr").count(), 1)
  assert.equal(await frame.locator(".drop-task[data-on]").isVisible(), true)
  assert.equal(await frame.locator(".dq-field").isVisible(), true)
  await page.close()
})

test("without scripts, as in a folder's preview, every task shows as a plain doc", { timeout: 30000 }, async () => {
  const { html } = await renderMarkdownCached("queue.md", async () => source)
  const page = await browser.newPage({ javaScriptEnabled: false })
  await page.setContent(planDocument("markdown", source, false, html))
  assert.deepEqual(
    await page.locator(".drop-task").evaluateAll((tasks) => tasks.map((task) => task.checkVisibility())),
    [true, true, true],
  )
  await page.close()
})
