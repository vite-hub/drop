import assert from "node:assert/strict"
import { chromium } from "playwright"
import { afterAll, beforeAll, test, vi } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
const { queueTasks } = await import("../../server/utils/markdown-queue.ts")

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

async function open(
  viewport = { width: 1100, height: 760 },
  markdown = source,
  name = "queue.md",
  { silent = false } = {},
) {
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
      // Drop's side, as the viewer does it: it keeps what the frame sends and says which task to show.
      body: `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
        <iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}"></iframe>
        <script>
          window.messages = []
          window.silent = ${silent}
          window.show = (id, picked = null, match = null) =>
            document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "queue-show", id, picked, match }, "*")
          addEventListener("message", (e) => {
            window.messages.push(e.data)
            if (e.data?.type === "queue" && !window.silent) window.show(e.data.tasks[0].id)
          })
        </script>`,
    })
  })
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.messages.some((m) => m.type === "queue"))
  const frame = page.frames()[1]
  await page.locator("iframe").focus()
  return { page, frame }
}

const shown = (frame) =>
  frame.evaluate(() => ({
    ids: [...document.querySelectorAll(".drop-task")]
      .filter((task) => task.checkVisibility())
      .map((task) => task.dataset.quizId),
    picked: document.querySelector(".drop-task[data-on] li[data-picked]")?.dataset.key ?? null,
    match: document.querySelector(".drop-task[data-on] li[data-match]")?.dataset.key ?? null,
    scrolls: document.scrollingElement.scrollHeight > innerHeight,
  }))
const sent = (page, type) => page.evaluate((type) => window.messages.filter((m) => m.type === type), type)

test("the browser and read_drop share the first queue's task catalogue", { timeout: 30000 }, async () => {
  const markdown = `:::task{#standalone}
Not part of this queue.
:::

::queue
:::task{#first}
### Re**try** &amp; verify

#options
- Re**try** the check
:::
::

::queue
:::task{#second}
Not part of the first queue.
:::
::
`
  const name = "multiple-queues.md"
  const { page } = await open(undefined, markdown, name)
  try {
    const [queue] = await sent(page, "queue")
    const { html } = await renderMarkdownCached(name, async () => markdown)
    assert.deepEqual(queueTasks(html), queue.tasks)
    assert.deepEqual(queue.tasks, [{ id: "first", title: "Retry & verify", options: ["Retry the check"] }])
  } finally {
    await page.close()
  }
})
// What a key sends up to Drop, once it arrives: postMessage is asynchronous.
async function keyAfter(page, key) {
  const before = (await sent(page, "queue-key")).length
  await page.keyboard.press(key)
  await page.waitForFunction((n) => window.messages.filter((m) => m.type === "queue-key").length > n, before)
  const { __drop: _drop, type: _type, ...rest } = (await sent(page, "queue-key")).at(-1)
  return rest
}

test("a queue hands Drop its tasks and shows the one Drop asks for", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  const [ready] = await sent(page, "comark-quiz:ready")
  assert.deepEqual(ready.detail.ids, ["ENG-101", "reply-42", "ENG-102"])
  const [queue] = await sent(page, "queue")
  assert.deepEqual(queue.tasks, [
    {
      id: "ENG-101",
      title: "Review the presence PR",
      options: ["Merge as is", "Ask for a test first", "Close it"],
    },
    { id: "reply-42", title: "Reply to a question about pricing", options: [] },
    { id: "ENG-102", title: "Rename the export button", options: [] },
  ])
  assert.equal(queue.__drop, true)
  await frame.waitForFunction(() => !document.documentElement.classList.contains("drop-queue-wait"))
  assert.deepEqual(await shown(frame), { ids: ["ENG-101"], picked: null, match: null, scrolls: false })
  assert.equal(
    await frame.locator(".drop-task[data-on] h3 a").getAttribute("href"),
    "https://example.com/issues/ENG-101",
  )
  assert.equal(await frame.locator(".dq-count").count(), 0)

  await page.evaluate(() => window.show("ENG-101", "2", "3"))
  await frame.waitForFunction(() => document.querySelector("li[data-picked]"))
  assert.deepEqual(await shown(frame), { ids: ["ENG-101"], picked: "2", match: "3", scrolls: false })
  await page.evaluate(() => window.show("ENG-102"))
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "ENG-102")
  assert.deepEqual(await shown(frame), { ids: ["ENG-102"], picked: null, match: null, scrolls: false })
  await page.evaluate(() => window.show(null))
  await frame.waitForFunction(() => !document.querySelector(".drop-task[data-on]"))
  await page.close()
})

test("keys pressed in the frame go to Drop, and the frame never moves on its own", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]"))
  assert.deepEqual(await keyAfter(page, "j"), { key: "next" })
  assert.deepEqual(await keyAfter(page, "ArrowDown"), { key: "next" })
  assert.deepEqual(await keyAfter(page, "k"), { key: "prev" })
  assert.deepEqual(await keyAfter(page, "2"), { key: "pick", n: 2 })
  assert.deepEqual(await keyAfter(page, "Enter"), { key: "focus" })
  assert.deepEqual(await keyAfter(page, "a"), { key: "type", text: "a" })
  assert.deepEqual(await keyAfter(page, "Control+z"), { key: "undo" })
  assert.deepEqual(await keyAfter(page, "Control+Shift+Slash"), { key: "help" })
  assert.deepEqual((await shown(frame)).ids, ["ENG-101"])
  assert.equal((await sent(page, "comark-quiz:answer")).length, 0)
  await page.close()
})

test("clicking an option asks Drop to pick it, and its own controls don't", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  await frame.evaluate(() => {
    const details = document.createElement("details")
    details.innerHTML = "<summary>Evidence</summary>CI log"
    document.querySelector(".drop-task[data-on] .drop-task-options li").append(details)
  })
  await frame.locator(".drop-task[data-on] summary").click()
  await frame
    .locator(".drop-task[data-on] .drop-task-options li")
    .nth(2)
    .click({ position: { x: 5, y: 5 } })
  await page.waitForFunction(() => window.messages.some((m) => m.type === "queue-pick"))
  assert.deepEqual(
    (await sent(page, "queue-pick")).map(({ id, key }) => ({ id, key })),
    [{ id: "ENG-101", key: "3" }],
  )
  await page.close()
})

test("a frame Drop never answers still shows its first task", { timeout: 30000 }, async () => {
  const { page, frame } = await open(undefined, source, "queue.md", { silent: true })
  assert.deepEqual((await shown(frame)).ids, [])
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]"), null, { timeout: 4000 })
  assert.deepEqual((await shown(frame)).ids, ["ENG-101"])
  await page.close()
})

test(
  "an image that loads late shrinks to fit, and what still overflows scrolls inside the task",
  { timeout: 30000 },
  async () => {
    const { page, frame } = await open({ width: 390, height: 650 })
    await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]"))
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

test("a queue with an inline comment still shows its task", { timeout: 30000 }, async () => {
  const commented = source.replace(
    "The cursor list flickers",
    'The cursor :comment[list]{by="Ada" note="Which list?"} flickers',
  )
  const { page, frame } = await open(undefined, commented, "queue-comment.md")
  await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]"))
  assert.equal(await frame.locator(".typeset > .cr").count(), 1)
  assert.equal(await frame.locator(".drop-task[data-on]").isVisible(), true)
  await page.close()
})

test("opened outside Drop, J and K step through the tasks with a count", { timeout: 30000 }, async () => {
  const { html } = await renderMarkdownCached("queue.md", async () => source)
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
  await page.setContent(planDocument("markdown", source, false, html))
  const on = () => page.evaluate(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId)
  assert.equal(await on(), "ENG-101")
  assert.equal(await page.locator(".dq-count").textContent(), "1 / 3")
  await page.keyboard.press("j")
  assert.equal(await on(), "reply-42")
  await page.keyboard.press("j")
  await page.keyboard.press("j")
  assert.equal(await on(), "ENG-102")
  await page.keyboard.press("k")
  assert.equal(await on(), "reply-42")
  assert.equal(await page.locator(".dq-count").textContent(), "2 / 3")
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
