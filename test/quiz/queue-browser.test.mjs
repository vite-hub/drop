import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { afterAll, beforeAll, test, vi } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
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
let overlay
beforeAll(async () => {
  overlay = await viewerOverlay()
  browser = await chromium.launch()
})
afterAll(() => browser?.close())

async function open(
  viewport = { width: 1100, height: 760 },
  markdown = source,
  name = "queue.md",
  { silent = false, touch = false, overlay = "" } = {},
) {
  const { html } = await renderMarkdownCached(name, async () => markdown)
  vi.stubGlobal("location", { origin: "https://drop.test" })
  const escaped = planDocument("markdown", markdown, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  vi.unstubAllGlobals()
  const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: overlay ? "reduce" : "no-preference" })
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
            if (e.data?.type === "queue" && !window.silent) window.show(e.data.tasks[0]?.id ?? null)
          })
        </script>${overlay}`,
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

test("a recognized empty queue reports its summary to the viewer", async () => {
  const { page, frame } = await open(undefined, "::queue\n::\n", "empty-queue.md", { overlay })
  try {
    assert.deepEqual((await sent(page, "queue"))[0].tasks, [])
    await page.waitForFunction(() => window.queue?.summary.value)
    await frame.waitForFunction(() => !document.documentElement.classList.contains("drop-queue-wait"))
  } finally {
    await page.close()
  }
})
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

test("an option with code and a link wraps as one paragraph, not as columns", { timeout: 30000 }, async () => {
  const tail = "and ask whether the agent should add the missing levels there or leave it to them. ".repeat(4)
  const markdown = `::queue
:::task{#inline}
### Ask about the table
#options
- Send it: \`@ada\` edited \`health_table\`, see [the docs](https://example.com/docs) ${tail}
- Leave it
:::
::
`
  const { page, frame } = await open(undefined, markdown, "inline-option.md")
  try {
    const lefts = await frame.evaluate(() => {
      const option = document.querySelector(".drop-task[data-on] .drop-task-options li")
      const texts = []
      const walk = document.createTreeWalker(option, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) if (walk.currentNode.textContent.trim()) texts.push(walk.currentNode)
      const rects = (node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return [...range.getClientRects()].map((rect) => Math.round(rect.left))
      }
      return { first: rects(texts[0])[0], last: rects(texts.at(-1)) }
    })
    // The text after the link wraps back under "Send it:"; as a flex column of its own it would start right of the link.
    assert.ok(lefts.last.length > 1, "the long option wraps")
    assert.ok(
      lefts.last.slice(1).every((left) => Math.abs(left - lefts.first) <= 1),
      JSON.stringify(lefts),
    )
  } finally {
    await page.close()
  }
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

// A finger dragged across the frame, as CDP's touch events (synthesized scroll gestures don't reach into a frame).
const touchscreens = new WeakMap()
async function drag(page, from, by) {
  if (!touchscreens.has(page)) touchscreens.set(page, await page.context().newCDPSession(page))
  const cdp = touchscreens.get(page)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] })
  for (let i = 1; i <= 12; i++) {
    const point = { x: from.x + (by.x * i) / 12, y: from.y + (by.y * i) / 12 }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] })
    await page.waitForTimeout(16)
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

async function viewerOverlay() {
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const { descriptor } = parse(readFileSync(`${root}app/components/viewer/ViewerQueue.vue`, "utf8"))
  const component = transpileModule(compileScript(descriptor, { id: "queue", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText.replace('from "vite-hub/ui"', 'from "queue-composer"')
  const viewer = readFileSync(`${root}app/components/DropViewer.vue`, "utf8")
  const shortcuts = transpileModule(
    viewer.slice(viewer.indexOf("function runShortcut("), viewer.indexOf('onKeyStroke(["["')),
    {
      compilerOptions: { module: ModuleKind.ESNext },
    },
  ).outputText
  const utilities = await compile("@theme { --spacing: .25rem; } @tailwind utilities;")
  const css = utilities.build([...new Set(descriptor.template.content.match(/[^\s'"<>]+/g))])
  const fixture = `
    import * as Vue from 'vue'
    import * as VueUse from '@vueuse/core'
    import Overlay from 'queue-overlay'
    import { useDictation } from '${root}app/composables/useDictation.ts'
    import { useViewerQueue } from '${root}app/composables/useViewerQueue.ts'
    Object.assign(window, Vue, VueUse, {
      useDictation, useHead() {}, useRoute: () => ({ query: {} }),
      injectDrop: () => ({ addComment: (_target, body) => window.posted.push(body) && { value: {} } }),
      injectDropComments: () => ({ people: Vue.ref([]) }),
    })
    const app = Vue.createApp({ setup() {
      const { onKeyStroke } = VueUse
      const useKbd = () => ({ macOS: Vue.ref(false) })
      const editing = Vue.ref(false)
      const copyLink = () => window.actions.push('copy')
      const toggleZen = () => window.actions.push('zen')
      const usage = { key: (_key, action) => action() }
      window.actions = []
      window.posted = []
      ${shortcuts}
      const panel = Vue.ref()
      const writable = Boolean(window.canWrite)
      const queue = window.queue = useViewerQueue({
        drop: Vue.ref({ link: 'test' }), comments: Vue.ref([]),
        quiz: {
          decision() {}, actionTime: () => 1,
          answer: ({ choice }) => { window.actions.push(choice); return 'applied' },
        },
        canDecide: () => writable, latest: () => false, send: ({ id, picked, match }) => window.show(id, picked, match),
        key: (key, extra) => panel.value?.press(key, extra),
      })
      const receive = (message) => {
        if (['queue', 'queue-at', 'queue-key'].includes(message?.type)) queue.receive(message)
      }
      window.messages.forEach(receive)
      addEventListener('message', ({ data }) => receive(data))
      return () => Vue.h(Overlay, { ref: panel, queue, canComment: writable, canDecide: writable })
    } })
    app.component('UTooltip', { setup: (_, { slots }) => () => slots.default?.() })
    for (const name of ['UIcon', 'UButton', 'UBadge', 'UKbd', 'USlideover', 'UModal', 'ViewerQueueMessages', 'NuxtLink']) {
      app.component(name, { render: () => null })
    }
    app.mount('#overlay')
  `
  const modules = {
    "queue-fixture": fixture,
    "queue-overlay": component,
    "queue-composer": `
      import { h } from 'vue'
      export const CommentComposer = {
        props: ['modelValue', 'placeholder'], emits: ['update:modelValue', 'submit'],
        render() { return h('div', [
          h('textarea', { value: this.modelValue, placeholder: this.placeholder,
            onInput: (event) => this.$emit('update:modelValue', event.target.value) }),
          h('button', { onClick: () => this.$emit('submit', { body: this.modelValue, files: [], mentions: [] }) }, 'Send'),
        ]) },
      }
    `,
  }
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { alias: { "#shared": `${root}shared` } },
    plugins: [
      {
        name: "queue-fixture",
        resolveId: (id) => {
          if (id.endsWith("queue-fixture")) return "\0queue-fixture"
          if (Object.hasOwn(modules, id)) return `\0${id}`
        },
        load: (id) => (id.startsWith("\0") ? modules[id.slice(1)] : undefined),
      },
    ],
    build: { write: false, lib: { entry: "\0queue-fixture", formats: ["es"] } },
  })
  const script = (Array.isArray(result) ? result[0] : result).output.find(
    (item) => item.type === "chunk" && item.isEntry,
  ).code
  return `<style>${css}</style><div id="overlay"></div><script type="module">${script}</script>`
}

test("the real phone Summary swipes back, scrolls vertically, and opens task links", { timeout: 30000 }, async () => {
  const extra = Array.from({ length: 24 }, (_, index) => `:::task{#extra-${index}}\nExtra task ${index}\n:::\n`).join(
    "\n",
  )
  const markdown = source.replace(":::task{#ENG-102}", `${extra}\n:::task{#ENG-102}`)
  const { page, frame } = await open({ width: 390, height: 844 }, markdown, "queue.md", {
    silent: true,
    touch: true,
    overlay,
  })
  const summary = page.getByRole("region", { name: "Summary" })
  const last = frame.locator('.drop-task[data-on][data-quiz-id="ENG-102"]')
  try {
    await page.waitForFunction(() => window.queue?.tasks.value.length)
    await page.evaluate(() => window.queue.open("ENG-102"))
    await last.waitFor()
    await frame.waitForFunction(() => {
      const track = document.querySelector(".drop-queue")
      return track.scrollLeft === track.scrollWidth - 2 * track.clientWidth
    })
    await drag(page, { x: 300, y: 300 }, { x: -240, y: 0 })
    await summary.waitFor()
    await drag(page, { x: 140, y: 550 }, { x: 0, y: -280 })
    await page.waitForFunction(() => document.querySelector('[aria-label="Summary"]')?.scrollTop > 0)
    await drag(page, { x: 75, y: 310 }, { x: 240, y: 0 })
    await summary.waitFor({ state: "hidden" })
    await last.waitFor()
    // A tap while the swipe's fling still runs only stops the fling, as on a phone, so tap until Summary opens.
    for (let tries = 0; tries < 5 && !(await summary.isVisible()); tries++) {
      await page.getByRole("button", { name: "Queue", exact: true }).tap()
      await summary.waitFor({ timeout: 1000 }).catch(() => {})
    }
    await summary.getByRole("button", { name: /ENG-101/ }).tap()
    await frame.locator('.drop-task[data-on][data-quiz-id="ENG-101"]').waitFor()
    assert.deepEqual(await sent(page, "queue-pick"), [])
  } finally {
    await page.close()
  }
})

test("on a phone, a swipe asks Drop for the next task and never decides", { timeout: 30000 }, async () => {
  const { page, frame } = await open({ width: 390, height: 844 }, source, "queue.md", { touch: true })
  const track = () =>
    frame.evaluate(() => {
      const queue = document.querySelector(".drop-queue")
      return {
        at: Math.round(queue.scrollLeft / queue.clientWidth),
        inert: [...queue.querySelectorAll(".drop-task")].map((task) => task.inert),
      }
    })
  try {
    assert.deepEqual(await track(), { at: 0, inert: [false, true, true] })
    await drag(page, { x: 300, y: 300 }, { x: -240, y: 0 })
    await page.waitForFunction(() => window.messages.some((m) => m.type === "queue-at"))
    assert.deepEqual(
      (await sent(page, "queue-at")).map(({ id }) => id),
      ["reply-42"],
    )
    assert.deepEqual(await sent(page, "queue-pick"), [])
    await page.evaluate(() => window.show("reply-42"))
    await frame.waitForFunction(() => document.querySelector(".drop-task[data-on]")?.dataset.quizId === "reply-42")
    assert.deepEqual(await track(), { at: 1, inert: [true, false, true] })

    // Drop moving on (its arrows, or the summary's list) slides the carousel along.
    await page.evaluate(() => window.show("ENG-102"))
    await frame.waitForFunction(() => {
      const queue = document.querySelector(".drop-queue")
      return queue.scrollLeft === 2 * queue.clientWidth
    })

    // Past the last task, the summary.
    await drag(page, { x: 300, y: 300 }, { x: -240, y: 0 })
    await page.waitForFunction(() => window.messages.some((m) => m.type === "queue-at" && m.id === null))
    assert.deepEqual(await sent(page, "queue-pick"), [])
  } finally {
    await page.close()
  }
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

test("keys typed in a field inside a shadow root stay in that field", { timeout: 30000 }, async () => {
  const { page, frame } = await open()
  try {
    await frame.evaluate(() => {
      const host = document.createElement("x-comments")
      host.attachShadow({ mode: "open" }).innerHTML = "<textarea></textarea>"
      document.body.append(host)
    })
    await frame.locator("x-comments textarea").focus()
    await page.keyboard.type("jk 2lz")
    assert.equal(await frame.locator("x-comments textarea").inputValue(), "jk 2lz")
    await page.keyboard.press("Control+z")
    assert.equal(await frame.locator("x-comments textarea").inputValue(), "")
    await page.keyboard.press("Control+Shift+Slash")
    assert.deepEqual(await sent(page, "queue-key"), [])
    assert.deepEqual(await sent(page, "key"), [])
  } finally {
    await page.close()
  }
})

test(
  "moving focus from a comment thread to Reply keeps viewer shortcuts out of the editor",
  { timeout: 30000 },
  async () => {
    const { page } = await open(undefined, source, "queue.md", { overlay })
    try {
      await page.waitForFunction(() => window.queue?.task.value)
      await page.evaluate(() => {
        const host = document.createElement("x-comments")
        host.attachShadow({ mode: "open" }).innerHTML = '<div tabindex="0">Thread</div><textarea></textarea>'
        document.body.append(host)
        const pageButton = document.createElement("button")
        pageButton.textContent = "Page control"
        document.body.append(pageButton)
      })
      await page.locator("x-comments div").focus()
      const reply = page.locator("x-comments textarea")
      await reply.focus()
      await page.keyboard.type("lz")
      assert.equal(await reply.inputValue(), "lz")
      assert.deepEqual(await page.evaluate(() => window.actions), [])
      await page.getByRole("button", { name: "Page control" }).focus()
      await page.keyboard.press("l")
      await page.keyboard.press("z")
      assert.deepEqual(await page.evaluate(() => window.actions), ["copy", "zen"])
    } finally {
      await page.close()
    }
  },
)

test(
  "the numbered composer posts the whole comment without deciding from either surface",
  { timeout: 30000 },
  async () => {
    const { page } = await open(undefined, source, "queue.md", {
      overlay: `<script>window.canWrite = true</script>${overlay}`,
    })
    const field = page.locator("[data-queue-composer] textarea")
    try {
      await field.waitFor()
      await page.locator("body").evaluate((body) => {
        body.tabIndex = -1
        body.focus()
      })
      for (const inFrame of [false, true]) {
        if (inFrame) await page.locator("iframe").focus()
        await page.keyboard.press("4")
        await page.waitForFunction(() => document.activeElement?.matches("[data-queue-composer] textarea"))
        await field.fill("1. Please do not merge")
        await page.getByRole("button", { name: "Send" }).click()
        await page.waitForFunction(() => window.queue.draft.value.body === "")
      }
      assert.deepEqual(await page.evaluate(() => window.posted), ["1. Please do not merge", "1. Please do not merge"])
      assert.deepEqual(await page.evaluate(() => window.actions), [])
      await field.fill("1. Ship it")
      await page.getByRole("button", { name: "Send" }).click()
      await page.waitForFunction(() => window.queue.draft.value.body === "")
      assert.deepEqual(await page.evaluate(() => window.actions), [["1"]])
    } finally {
      await page.close()
    }
  },
)

test("a queue with nine options does not advertise an unusable composer digit", { timeout: 30000 }, async () => {
  const markdown = source.replace(
    "- Close it",
    ["- Close it", ...Array.from({ length: 6 }, (_, index) => `- Option ${index + 4}`)].join("\n"),
  )
  const { page } = await open(undefined, markdown, "nine-options.md", {
    overlay: `<script>window.canWrite = true</script>${overlay}`,
  })
  try {
    await page.locator("[data-queue-composer]").waitFor()
    assert.equal(await page.locator("[data-queue-composer-key]").count(), 0)
  } finally {
    await page.close()
  }
})
