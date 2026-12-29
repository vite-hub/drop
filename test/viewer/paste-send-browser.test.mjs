import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium, firefox } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { dockStyles } from "./dock-styles.mjs"

// A paste into a comment or answer box sends it (drop#365). Mount each box that does, with its production CSS, paste
// for real, and read where the box and what holds it sit on every frame from the paste until the message has settled.
const root = fileURLToPath(new URL("../../", import.meta.url))
const components = new Map()
const candidates = []
let styles = dockStyles
for (const name of [
  "ViewerReviewDock",
  "ViewerDecision",
  "ViewerPageComposer",
  "ViewerPinComposer",
  "ViewerCommentThread",
]) {
  const { descriptor } = parse(readFileSync(`${root}app/components/viewer/${name}.vue`, "utf8"))
  const id = `data-v-${name}`
  const scoped = descriptor.styles.some((style) => style.scoped)
  let code = transpileModule(compileScript(descriptor, { id, inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText
  for (const style of descriptor.styles)
    styles += compileStyle({ source: style.content, id, scoped: style.scoped }).code
  if (scoped)
    code =
      code.replace("export default", "const component =") + `\ncomponent.__scopeId = "${id}"; export default component`
  components.set(name, code)
  for (const match of descriptor.scriptSetup.content.matchAll(/"([^"]*)"/g)) candidates.push(...match[1].split(/\s+/))
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
}
const utilities = await compile(
  "@theme { --spacing: .25rem; --breakpoint-sm: 40rem; --text-sm: .875rem; --text-xs: .75rem; } @layer utilities { @tailwind utilities; }",
)
// The dock picks fixed or absolute in a :class binding, which the scan above does not read.
styles += utilities.build([...candidates, "fixed", "z-[60]"])

const entry = `
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  import Dock from "ViewerReviewDock"
  import Decision from "ViewerDecision"
  import PageComposer from "ViewerPageComposer"
  import PinComposer from "ViewerPinComposer"
  import CommentThread from "ViewerCommentThread"
  import { useKeyboardOpen } from "${root}app/composables/useKeyboardOpen.ts"
  import { usePasteSend } from "${root}app/composables/usePasteSend.ts"
  import { pickFrom, toggleOption, writeAnswer } from "${root}app/utils/decision-answer.ts"
  import { messageTime, messageTimeTitle } from "${root}app/utils/format.ts"
  import { toThread } from "${root}app/utils/comment-threads.ts"
  import { withOutbox } from "${root}app/utils/comment-outbox.ts"
  import { replyKey, replyMessageId } from "vite-hub/comments/client"
  Object.assign(window, Vue, VueUse, { useKeyboardOpen, usePasteSend, toggleOption, writeAnswer })
  window.useRelativeNow = () => Vue.ref(Date.now())
  window.useHead = () => {}
  window.useInboxDelivery = () => ({ account: () => undefined })
  window.useNotify = () => ({ done: () => {} })
  window.useConfirm = () => async () => false
  window.useVersionTo = () => () => ""
  window.injectDrop = () => ({ drop: { data: Vue.ref({ kind: "markdown", versions: [] }) } })
  window.sent = []
  const params = new URL(location.href).searchParams
  const at = Date.now() - 6 * 60_000
  const person = { authorId: "sam", authorName: "Sam", authorImage: null, agent: null, mentions: [], attachments: [], editedAt: null, mine: false }
  const comment = Vue.ref({
    ...person, id: "c1", messageId: "m1", n: 1, kind: "area", selector: "", ox: 0, oy: 0, ow: 0, oh: 0, quote: null,
    suggestion: null, at: null, pdfPage: null, ink: null, label: null, page: null, body: "The price wraps on a phone.",
    resolved: false, resolvedAt: null, createdAt: at, updatedAt: at, version: 1, replies: [], people: [],
  })
  // With ?outbox a reply goes as in Drop: useDrop names it with the id the server will store it under, the outbox keeps
  // it, withOutbox shows it as pending, and when the save answers, useDrop's replied puts the server's copy in its place.
  const entries = Vue.shallowRef([])
  const replyIds = Vue.shallowRef(new Map())
  const accepted = new Map()
  const shown = Vue.computed(() =>
    withOutbox([comment.value], entries.value, { drop: "d1", author: () => ({ name: "Me" }), accepted, replyIds: replyIds.value })[0],
  )
  async function keep(id, body) {
    const requestId = crypto.randomUUID()
    const message = await replyMessageId(id, requestId)
    replyIds.value = new Map([...replyIds.value, [replyKey(id, requestId), message]])
    const at = Date.now()
    const entry = { id: crypto.randomUUID(), requestId, account: "me", kind: "reply", input: { threadId: id, body, mentions: [] }, subject: { kind: "drop", id: "d1" }, files: [], createdAt: at, order: at, status: "sending" }
    entries.value = [...entries.value, entry]
    const save = () => {
      accepted.set(requestId, id)
      const saved = { ...person, id: message, body, authorId: "me", authorName: "Me", mine: true, createdAt: at, requestId }
      comment.value = { ...comment.value, replies: [...comment.value.replies, saved] }
      window.saved = performance.now()
      setTimeout(() => (entries.value = entries.value.filter((item) => item !== entry)))
    }
    if (params.has("holdReply")) window.finishReply = save
    else setTimeout(save, 400)
  }
  window.useImagePicks = () => {
    const picks = Vue.shallowRef([])
    const add = files => { picks.value = [...picks.value, ...files.map(file => ({ file, url: "data:image/png;base64," }))] }
    const remove = pick => { picks.value = picks.value.filter(item => item !== pick) }
    return {
      picks, add, remove,
      problem: Vue.ref(),
      files: Vue.computed({
        get: () => picks.value.map(pick => pick.file),
        set: next => { picks.value = picks.value.filter(pick => next.includes(pick.file)); add(next.filter(file => !picks.value.some(pick => pick.file === file))) },
      }),
      clear: () => { picks.value = [] },
      open: () => {},
      paste: event => {
        const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith("image/"))
        if (!files.length) return
        event.preventDefault()
        add(files)
      },
      drop: () => {},
    }
  }
  const { provideReviewDraft, injectReviewDraft } = await import("${root}app/composables/useReviewDraft.ts")
  window.injectReviewDraft = injectReviewDraft
  window.injectSiteCommentFields = () => undefined
  window.injectDropComments = () => ({
    user: { id: "me", name: "Me" },
    people: Vue.ref([]),
    users: async () => params.has("mentions") ? [
      { id: "ada", name: "Ada", username: "ada-l" },
      { id: "assistant", name: "Ada", username: "agent.1234567890", kind: "agent" },
    ] : [],
    attachmentUrl: () => "",
    can: () => true,
    thread: (item) => toThread(item, { kind: "drop", id: "d1" }),
    // As the outbox does: the reply shows once it is kept in this browser, and the call settles then.
    reply: (id, body, mentions, files) => {
      window.sent.push({ body, files: files.length, ...(params.has("mentions") ? { mentions } : {}) })
      if (params.has("outbox")) return keep(id, body)
      return new Promise((resolve, reject) => {
        const finish = () => {
          if (params.has("failSave")) return reject(new Error("Couldn't keep the reply"))
          const reply = { ...person, id: "r" + window.sent.length, body, authorId: "me", authorName: "Me", mine: true, createdAt: Date.now() }
          comment.value = { ...comment.value, replies: [...comment.value.replies, reply] }
          resolve()
        }
        if (params.has("holdReply")) window.finishReply = finish
        else setTimeout(finish, 250)
      })
    },
    addPageComment: async (body, files, mentions) => {
      window.sent.push({ body, files: files.length, ...(params.has("mentions") ? { mentions } : {}) })
      return { value: {} }
    },
  })
  const which = params.get("box")
  const app = Vue.createApp({
    setup() {
      const draft = provideReviewDraft()
      // As DropViewer does: the comment goes to the outbox and the box starts over.
      const submit = (body, files, mentions) => {
        window.sent.push({ body, files: files.length, ...(params.has("mentions") ? { mentions } : {}) })
        draft.clear()
        draft.mentions.value = []
      }
      if (which === "decision") {
        const at = Date.now() - 6 * 60_000
        const pick = Vue.ref(null)
        // With ?replies you have already taken part in a thread longer than the card.
        const reply = n => ({ id: "r" + n, body: n + ". " + "The total moves under the fold on a small screen. ".repeat(4), by: "Sam", agent: null, version: 1, at, editedAt: null, mine: n === 2 && params.has("replies") })
        const thread = Vue.ref(params.has("replies") ? [1, 2, 3].map(reply) : params.has("poll") ? [] : [
          { id: "a", body: "Which one loads faster on a phone?", by: "Sam", agent: null, version: 1, at, editedAt: null, mine: false },
        ])
        if (params.has("mentions") && params.has("replies"))
          Object.assign(thread.value[1], { body: "@former check", mentions: ["ada"], mentionNames: { ada: "former" } })
        window.receive = () => { thread.value = [...thread.value, reply(thread.value.length + 1)] }
        const decisions = [{ id: "approach", question: "Which approach should we take?", options: [{ title: "Static" }, { title: "Server" }] }]
        // As DropViewer's decide does: your message shows at once, and the saved copy replaces it when the server answers.
        const answer = (index, value, onSaved) => {
          pick.value = pickFrom(decisions[index], value, 1, "Me", pick.value)
          if (!value.message) return
          const pending = { id: "pending-1", body: value.text, by: "Me", agent: null, version: 1, at: Date.now(), editedAt: null, mine: true }
          thread.value = [...thread.value, pending]
          window.sent.push({ body: value.text, files: value.files?.length ?? 0, ...(params.has("mentions") ? { mentions: value.mentions } : {}) })
          const save = () => {
            thread.value = thread.value.map(message => message.id === pending.id ? { ...pending, id: "saved-1" } : message)
            onSaved?.(true)
          }
          if (params.has("holdSave")) {
            window.finishSave = save
            return
          }
          setTimeout(() => {
            save()
          }, 250)
        }
        return () => Vue.h(Dock, { open: false, heading: "none", overlay: true }, {
          decision: () => Vue.h(Decision, {
            decisions, picks: [pick.value], threads: [thread.value], onAnswer: answer,
            ref: value => { window.panel = value },
            onEdit: (index, id, body, mentions) => window.sent.push({ id, body, mentions }),
            votes: params.has("poll") && pick.value ? [[pick.value]] : undefined, version: 1,
          }),
          toolbar: () => Vue.h("button", null, "Tools"),
        })
      }
      const card = child => Vue.h("div", { "data-card": "", style: "position: fixed; left: 40px; top: 120px; width: 320px; border: 1px solid #ddd; border-radius: 12px; background: white" }, child)
      if (which === "page") return () => card(Vue.h(PageComposer))
      if (which === "pin") return () => card(Vue.h(PinComposer, { onSubmit: submit }))
      // A thread fills the dock or its card, so the card keeps its height and the messages scroll above the box.
      if (which === "reply" && params.has("outbox"))
        return () => Vue.h("div", { "data-card": "", style: "position: fixed; left: 40px; top: 120px; width: 320px; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 12px; background: white" }, Vue.h(CommentThread, { comment: shown.value }))
      if (which === "reply")
        return () => Vue.h("div", { "data-card": "", style: "position: fixed; left: 40px; top: 120px; width: 320px; height: 360px; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 12px; background: white" }, Vue.h(CommentThread, { comment: comment.value }))
      return () => card(Vue.h(CommentThread, { pending: { kind: "page", selector: "" }, onSubmit: submit }))
    },
  })
  Object.assign(app.config.globalProperties, { messageTime, messageTimeTitle })
  const passthrough = { setup: (_, { slots }) => () => slots.default?.() }
  app.component("UiTooltip", passthrough)
  app.component("UiModal", passthrough)
  app.component("UiButton", {
    inheritAttrs: false,
    props: ["loading", "disabled", "icon", "size", "color", "variant", "square", "label", "ui"],
    setup: (props, { attrs, slots }) => () =>
      Vue.h("button", { type: "button", ...attrs, disabled: props.disabled || props.loading, style: "width: 28px; height: 28px" }, slots.default?.() ?? props.label),
  })
  app.component("Icon", { render: () => Vue.h("span", { class: "iconify" }) })
  app.component("ViewerImagePicks", { render: () => null })
  app.component("UiDropdownMenu", passthrough)
  app.mount("#app")
`
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production"), "import.meta.client": "true" },
  resolve: { alias: { "#shared": root + "shared", "~": root + "app" } },
  plugins: [
    {
      name: "paste-send-fixture",
      resolveId: (id) => (id.endsWith("fixture") ? "\0fixture" : components.has(id) ? "\0" + id : undefined),
      load: (id) => (id === "\0fixture" ? entry : components.get(id.slice(1))),
    },
  ],
  build: { write: false, target: "esnext", lib: { entry: "\0fixture", formats: ["es"] } },
})
// The dynamic imports split it, so serve each chunk by its name.
const chunks = new Map(
  (Array.isArray(bundle) ? bundle[0] : bundle).output
    .filter((item) => item.type === "chunk")
    .map((item) => [item.isEntry ? "fixture.js" : item.fileName, item.code]),
)

// Each box, the part that holds the field and its buttons, and what the box sits in.
const boxes = {
  decision: {
    field: ".panel[data-open] textarea",
    composer: ".panel[data-open] .composer",
    around: "[data-decision]",
  },
  page: { field: "[data-page-composer] textarea", composer: "[data-page-composer]", around: "[data-card]" },
  pin: { field: "[data-pin-composer] textarea", composer: '[data-slot="comment-composer"]', around: "[data-card]" },
  thread: {
    field: "[data-comment-editor] textarea",
    composer: '[data-slot="comment-composer"]',
    around: "[data-card]",
  },
  reply: {
    field: '[data-variant="reply"] textarea',
    composer: '[data-variant="reply"]',
    around: "[data-card]",
  },
}
const DICTATED =
  "As noted in ./README.md, the second option reads better on a phone, but the button wraps and the price " +
  "moves below the fold. Could the button keep one line and the price stay next to it?"

async function open(browser, box, flag) {
  const context = await browser.newContext()
  if (browser.browserType() === chromium) await context.grantPermissions(["clipboard-read", "clipboard-write"])
  const page = await context.newPage()
  await page.route("**/*", (route) =>
    route.fulfill(
      chunks.has(new URL(route.request().url()).pathname.slice(1))
        ? { contentType: "text/javascript", body: chunks.get(new URL(route.request().url()).pathname.slice(1)) }
        : {
            contentType: "text/html",
            body: `<!doctype html><style>${styles}</style><div id="app"></div><script type="module" src="/fixture.js"></script>`,
          },
    ),
  )
  await page.goto(`https://drop.test/?box=${box}${flag ? `&${flag}` : ""}`)
  await page.locator(boxes[box].field).waitFor({ timeout: 8000 })
  return page
}

test("the Inbox opens an older question message even when it is folded away", async () => {
  await using browser = await chromium.launch()
  const page = await open(browser, "decision", "poll&replies")
  await page.evaluate(() => window.receive())
  await page.locator('[data-message="r4"]').waitFor()
  assert.equal(await page.locator('[data-message="r1"]').count(), 0)
  await page.evaluate(() => window.panel.open(0, undefined, "r1"))
  const linked = page.locator('[data-message="r1"][data-linked-reply]')
  await linked.waitFor()
  const view = await page.locator("[data-decision] .scroller").boundingBox()
  const message = await linked.boundingBox()
  assert.ok(message.y < view.y + view.height && message.y + message.height > view.y)
}, 30_000)

test("selecting a member and an agent with the same name sends their own IDs from every composer", async () => {
  await using browser = await chromium.launch()
  for (const box of Object.keys(boxes)) {
    const page = await open(browser, box, "mentions")
    const field = page.locator(boxes[box].field)
    await field.fill("@ada-l")
    await page.getByRole("option", { name: /ada-l/ }).waitFor({ timeout: 3000 })
    await field.press("Enter")
    // Insert the query in one input event so an intermediate prefix cannot satisfy the option wait.
    await page.keyboard.insertText("@agent.")
    await page.getByRole("option", { name: /agent.1234567890/ }).waitFor({ timeout: 3000 })
    await field.press("Enter")
    await field.pressSequentially("review")
    // Wait for this composer's submit button to settle as the longer text wraps and the toolbar moves.
    const form = field.locator("xpath=ancestor::form[1]")
    await form.locator('[data-slot="prompt-input-submit"]').click({ timeout: 3000 })
    await page.waitForFunction(() => window.sent.length, null, { timeout: 3000 })
    assert.deepEqual(
      await page.evaluate(() => window.sent),
      [{ body: "@ada-l @agent.1234567890 review", files: 0, mentions: ["ada", "assistant"] }],
      box,
    )
    await page.close()
  }
}, 30_000)

test("editing a question keeps mentions across a rename and removes deleted mentions", async () => {
  await using browser = await chromium.launch()
  const page = await open(browser, "decision", "mentions&replies")
  const button = page.locator('[data-message="r2"]').getByRole("button", { name: "Edit your message" })
  const field = page.getByRole("textbox", { name: "Edit your message" })
  await button.press("Enter")
  await field.fill("@former please check")
  await field.press("Enter")
  await button.press("Enter")
  await field.fill("please check")
  await field.press("Enter")
  assert.deepEqual(await page.evaluate(() => window.sent), [
    { id: "r2", body: "@former please check", mentions: ["ada"] },
    { id: "r2", body: "please check", mentions: [] },
  ])
}, 30_000)

// Paste through the keyboard, as a dictation tool does, and sample every frame until the message has settled.
async function pasteAndWatch(page, box) {
  const { field, composer, around } = boxes[box]
  await page.locator(field).focus()
  if (box === "pin") {
    const { x, y, height } = await page.locator(field).boundingBox()
    await page.mouse.click(x - 2, y + height / 2)
  }
  await page.evaluate((text) => navigator.clipboard.writeText(text), DICTATED)
  await page.evaluate(
    ({ composer, around, field }) => {
      const rect = (selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect()
        return box && { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom }
      }
      window.frames = []
      const sample = () => {
        window.frames.push({
          composer: rect(composer),
          around: rect(around),
          text: document.querySelector(field)?.value,
        })
        if (window.frames.length < 45) requestAnimationFrame(sample)
      }
      sample()
    },
    { composer, around, field },
  )
  await page.keyboard.press("Control+V")
  await page.waitForFunction(() => window.frames.length >= 45)
  return page.evaluate(() => ({ frames: window.frames, sent: window.sent }))
}

// Positions and sizes round to whole pixels in a frame: 0.5px covers subpixel layout, and any jump is a line or more.
const TOLERANCE = 0.5
function assertStill(frames, key, label, fields = ["x", "y", "width", "height"]) {
  const first = frames[0][key]
  assert.ok(first, `${label}: there is a ${key}`)
  for (const [at, frame] of frames.entries())
    for (const field of fields)
      assert.ok(
        Math.abs(frame[key][field] - first[field]) <= TOLERANCE,
        `${label}: the ${key}'s ${field} moved from ${first[field]} to ${frame[key][field]} on frame ${at} (text in the box: ${JSON.stringify(frame.text?.slice(0, 20))})`,
      )
}

for (const [name, type] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
])
  for (const box of Object.keys(boxes))
    test(
      `${name}: a paste into the ${box} box sends it and nothing around the box moves`,
      { timeout: 30_000 },
      async () => {
        await using browser = await type.launch({
          firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
        })
        const page = await open(browser, box)
        const { frames, sent } = await pasteAndWatch(page, box)
        assert.deepEqual(sent, [{ body: DICTATED, files: 0 }])
        assert.ok(
          frames.every((frame) => !frame.text),
          "the pasted text never shows in the box",
        )
        // A question's box gives up its right end to Resolve thread once your first message is saved; its left edge,
        // top and height stay.
        assertStill(frames, "composer", box, box === "decision" ? ["x", "y", "height"] : undefined)
        // Under a question the new message takes its place in the thread above the box, so the card grows upward.
        assertStill(frames, "around", box, box === "decision" ? ["x", "width", "bottom"] : undefined)
      },
    )

// A pasted image waits in the box, so the reader can still say what it shows (Drop comment #2 on drop.quiver.dk).
test("Chromium: a pasted image sends nothing from any box", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  for (const box of Object.keys(boxes)) {
    const page = await open(browser, box)
    await page.locator(boxes[box].field).evaluate((field) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/plain", "Caption")
      clipboardData.items.add(new File(["png"], "shot.png", { type: "image/png" }))
      field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
    })
    await page.waitForTimeout(150)
    assert.deepEqual(await page.evaluate(() => window.sent), [], `the ${box} box sent on a pasted image`)
    await page.context().close()
  }
})

// A pasted link waits in the box too, so the reader can say what it's for (Drop toolbar comment #71).
test("Chromium: a pasted link stays in every box and sends nothing", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  for (const box of Object.keys(boxes)) {
    const page = await open(browser, box)
    const field = page.locator(boxes[box].field)
    for (const link of ["https://paulgraham.com/simply.html", "example.org/help", "[Example](/guide)"]) {
      await field.fill("Write it like ")
      await page.evaluate((link) => navigator.clipboard.writeText(link), link)
      await field.press("Control+V")
      await page.waitForTimeout(150)
      assert.deepEqual(await page.evaluate(() => window.sent), [], `the ${box} box sent on a pasted link`)
      assert.equal(await field.inputValue(), "Write it like " + link)
    }
    await page.context().close()
  }
})

test(
  "Chromium: a paste that cannot fit an emoji sends the native deletion of the selection",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const page = await open(browser, "decision")
    const field = page.locator(boxes.decision.field)
    await field.evaluate((el) => (el.maxLength = 4))
    await field.fill("xEND")
    await field.evaluate((el) => el.setSelectionRange(0, 1))
    await page.evaluate(() => navigator.clipboard.writeText("😀"))
    await page.keyboard.press("Control+V")
    await page.waitForFunction(() => window.sent.length === 1)
    assert.deepEqual(await page.evaluate(() => window.sent), [{ body: "END", files: 0 }])
  },
)

// The boxes that scroll between a message and its card, by their first class.
const scrollersAround = (node) => {
  const found = []
  for (let up = node.parentElement; up && !up.matches("[data-decision]"); up = up.parentElement)
    if (/auto|scroll/.test(getComputedStyle(up).overflowY)) found.push(up.classList[0])
  return found
}

for (const [method, width] of [
  ["vote", 1088],
  ["text", 1088],
  ["long text", 1088],
  ["long text", 320],
]) {
  // A vote and a short reply fit the room the poll keeps for them, so nothing moves. A long reply grows the card
  // upward: the answer box stays where it is and the reply shows whole above it.
  const still = method !== "long text"
  const name = still ? "keeps the question and options in place" : "shows whole above the answer box"
  test(`a first poll answer by ${method} ${name} at ${width}px`, async () => {
    await using browser = await chromium.launch()
    const page = await open(browser, "decision", "poll&holdSave")
    await page.setViewportSize({ width, height: 680 })
    const positions = () =>
      page
        .locator("[data-decision] :is(h2, .opt, textarea)")
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
    const before = await positions()
    const inPlace = async () =>
      still ? assert.deepEqual(await positions(), before) : assert.equal((await positions()).at(-1), before.at(-1))
    const field = page.getByRole("textbox")
    if (method === "vote") {
      const option = page.getByRole("button", { name: /Static/ })
      await option.press("Space")
      await page.getByRole("button", { name: /Static/, pressed: true }).waitFor()
      // The :active scale transition temporarily shifts the option's bounding box.
      await option.evaluate((button) => Promise.all(button.getAnimations().map((animation) => animation.finished)))
      assert.equal(await option.locator(".count").count(), 0, "one answer shows no percent")
    } else {
      const reply = method === "text" ? "Use both" : DICTATED
      await field.fill(reply)
      assert.deepEqual((await positions()).slice(0, 3), before.slice(0, 3))
      await field.press("Enter")
      await page.locator('[data-message="pending-1"]').getByText(reply).waitFor()
      await inPlace()
      await page.evaluate(() => window.finishSave())
      await page.getByRole("button", { name: "Resolve thread" }).waitFor()
      assert.equal(await field.inputValue(), "")
    }
    const tally = page.getByRole("status")
    await tally.getByText("1 answer", { exact: true }).waitFor()
    if (method !== "vote") await tally.getByText("(1 written)").waitFor()
    const count = await tally.boundingBox()
    const question = await page.getByRole("heading").boundingBox()
    assert.ok(count.x >= question.x + question.width)
    assert.ok(count.y >= question.y && count.y + count.height <= question.y + question.height)
    await inPlace()
    if (!still) {
      const message = page.locator('[data-message="saved-1"]')
      const [box, view] = [await message.boundingBox(), await page.locator("[data-decision] .scroller").boundingBox()]
      assert.ok(box.y >= view.y && box.y + box.height <= view.y + view.height, "the whole reply is in view")
      assert.deepEqual(await message.evaluate(scrollersAround), ["scroller"])
      await page.getByRole("button", { name: "Edit your message" }).press("Enter")
      assert.equal(await page.getByRole("textbox", { name: "Edit your message" }).inputValue(), DICTATED)
    }
  }, 30_000)
}

test("a poll you answered opens at its latest reply, scrolls as one, and follows a new reply", async () => {
  await using browser = await chromium.launch()
  const page = await open(browser, "decision", "poll&replies")
  await page.setViewportSize({ width: 1088, height: 680 })
  const scroller = page.locator("[data-decision] .scroller")
  const atEnd = () =>
    page.waitForFunction(() => {
      const box = document.querySelector("[data-decision] .scroller")
      return box.scrollHeight > box.clientHeight && box.scrollTop + box.clientHeight >= box.scrollHeight - 1
    })
  await atEnd()
  assert.deepEqual(await page.locator('[data-message="r3"]').evaluate(scrollersAround), ["scroller"])
  const resolve = await page.getByRole("button", { name: "Resolve thread" }).boundingBox()
  const composer = await page.locator(boxes.decision.composer).boundingBox()
  const middle = resolve.y + resolve.height / 2
  assert.ok(resolve.x >= composer.x + composer.width, "Resolve thread sits beside the answer box")
  assert.ok(middle >= composer.y && middle <= composer.y + composer.height, "and on its line")
  await page.evaluate(() => window.receive())
  await page.locator('[data-message="r4"]').waitFor()
  await atEnd()
  // Only the latest three show, so this one takes an earlier one's place and the card keeps its height.
  await page.evaluate(() => window.receive())
  await page.locator('[data-message="r5"]').waitFor()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await atEnd()
  // A reply that lands between the card's own scroll and its scroll event is followed too.
  await page.evaluate(() => {
    window.receive()
    requestAnimationFrame(() => setTimeout(window.receive))
  })
  await page.locator('[data-message="r7"]').waitFor()
  await atEnd()
  // Once you scroll up to read, a new reply leaves you there.
  await scroller.evaluate((box) => (box.scrollTop = 0))
  await page.evaluate(() => window.receive())
  await page.locator('[data-message="r8"]').waitFor()
  assert.equal(await scroller.evaluate((box) => box.scrollTop), 0)
}, 30_000)

test("replies leave the options in view for a reader who hasn't answered the poll", async () => {
  await using browser = await chromium.launch()
  const page = await open(browser, "decision", "poll")
  await page.setViewportSize({ width: 1088, height: 680 })
  const scroller = page.locator("[data-decision] .scroller")
  for (const id of ["r1", "r2", "r3"]) {
    await page.evaluate(() => window.receive())
    await page.locator(`[data-message="${id}"]`).waitFor()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  assert.ok(await scroller.evaluate((box) => box.scrollHeight > box.clientHeight + 1))
  assert.equal(await scroller.evaluate((box) => box.scrollTop), 0)
}, 30_000)

test(
  "Chromium: a question's new message animates in once and its saved copy doesn't replay it",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const page = await open(browser, "decision", "holdSave")
    await page.locator("[data-decision][data-settled]").waitFor({ timeout: 8000 })
    await pasteAndWatch(page, "decision")
    assert.match(
      await page.locator('[data-message="pending-1"]').evaluate((el) => getComputedStyle(el).animationName),
      /^sent(?:-|$)/,
    )
    await page.evaluate(() => window.finishSave())
    await page.waitForSelector('[data-message="saved-1"]')
    assert.equal(
      await page.locator('[data-message="saved-1"]').evaluate((el) => getComputedStyle(el).animationName),
      "none",
    )
    assert.equal(await page.locator(boxes.decision.field).inputValue(), "")
  },
)

test(
  "Chromium: a paste into a reply keeps what was typed around it, and a reply that isn't kept comes back with why",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    for (const flag of [undefined, "failSave"]) {
      const page = await open(browser, "reply", flag)
      const field = page.locator(boxes.reply.field)
      await field.fill("Before  after")
      await field.evaluate((el) => el.setSelectionRange(7, 7))
      await page.evaluate(() => navigator.clipboard.writeText("pasted"))
      await page.keyboard.press("Control+V")
      await page.waitForFunction(() => window.sent.length === 1)
      assert.deepEqual(await page.evaluate(() => window.sent), [{ body: "Before pasted after", files: 0 }])
      if (flag) {
        await page.getByText("Couldn't keep the reply").waitFor({ timeout: 4000 })
        assert.equal(await field.inputValue(), "Before pasted after")
      } else {
        await page.getByText("Before pasted after").waitFor({ timeout: 4000 })
        assert.equal(await field.inputValue(), "")
      }
      await page.context().close()
    }
  },
)

test("Chromium: pasting while a typed reply saves doesn't change or resend it", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const page = await open(browser, "reply", "holdReply")
  const field = page.locator(boxes.reply.field)
  await field.fill("First reply")
  await field.press("Enter")
  await page.waitForFunction(() => window.sent.length === 1)
  assert.equal(await field.evaluate((el) => el.readOnly), true)
  await page.evaluate(() => navigator.clipboard.writeText("Second reply"))
  await field.press("Control+V")
  assert.equal(await field.inputValue(), "First reply")
  await page.evaluate(() => window.finishReply())
  await page.getByText("First reply", { exact: true }).waitFor({ timeout: 4000 })
  assert.equal(await field.inputValue(), "")
  assert.deepEqual(await page.evaluate(() => window.sent), [{ body: "First reply", files: 0 }])
})

test(
  "Chromium: a pasted reply clears immediately but stays locked until a failed save restores it",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const page = await open(browser, "reply", "holdReply&failSave")
    const field = page.locator(boxes.reply.field)
    await page.evaluate(() => navigator.clipboard.writeText("First reply"))
    await field.press("Control+V")
    await page.waitForFunction(() => window.sent.length === 1)
    assert.equal(await field.inputValue(), "")
    assert.equal(await field.evaluate((el) => el.readOnly), true)
    await page.evaluate(() => navigator.clipboard.writeText("Second reply"))
    await field.press("Control+V")
    assert.equal(await field.inputValue(), "")
    await page.evaluate(() => window.finishReply())
    await page.getByText("Couldn't keep the reply").waitFor({ timeout: 4000 })
    assert.equal(await field.inputValue(), "First reply")
    assert.equal(await field.evaluate((el) => el.readOnly), false)
    assert.deepEqual(await page.evaluate(() => window.sent), [{ body: "First reply", files: 0 }])
  },
)

// The reply shows at once from the outbox, and the server's copy takes its place when the save answers. Drop names the
// waiting reply with the id the server stores it under, so the thread keeps its row: no second copy leaves while the
// saved one comes in, and the card doesn't shrink for a few frames.
const REPLY = "The total moves under the fold on a small screen. Could it stay next to the button instead?"
for (const [name, type] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
])
  for (const how of ["pasted", "typed"])
    test(
      `${name}: a ${how} reply shows once, and its saved copy takes its row in place`,
      { timeout: 30_000 },
      async () => {
        await using browser = await type.launch({
          firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
        })
        const page = await open(browser, "reply", "outbox&holdReply")
        const field = page.locator(boxes.reply.field)
        await field.focus()
        if (how === "typed") await field.fill(REPLY)
        else await page.evaluate((text) => navigator.clipboard.writeText(text), REPLY)
        await page.evaluate((text) => {
          const thread = document.querySelector('[data-slot="comment-thread"]')
          const card = document.querySelector("[data-comment-editor]")
          const row = () => {
            const walker = document.createTreeWalker(thread, NodeFilter.SHOW_TEXT)
            while (walker.nextNode())
              if (walker.currentNode.data.includes(text)) return walker.currentNode.parentElement
          }
          window.frames = []
          const sample = (now) => {
            window.frames.push({
              now,
              saved: Boolean(window.saved),
              copies: thread.textContent.split(text).length - 1,
              height: card.getBoundingClientRect().height,
              top: row()?.getBoundingClientRect().top,
            })
            if (!window.saved || now < window.saved + 1000) requestAnimationFrame(sample)
            else window.done = true
          }
          requestAnimationFrame(sample)
        }, REPLY)
        await page.keyboard.press(how === "typed" ? "Enter" : "Control+V")
        await page.getByText(REPLY, { exact: true }).waitFor({ timeout: 8000 })
        await page.waitForFunction(() => {
          const frames = window.frames
          const last = frames.at(-1)
          if (last?.top == null || last.copies !== 1) return false
          let start = frames.length - 1
          while (start > 0) {
            const prior = frames[start - 1]
            if (prior.top !== last.top || prior.height !== last.height || prior.copies !== 1) break
            start--
          }
          return (
            frames.length - start >= 4 &&
            last.now - frames[start].now >= 100 &&
            !document
              .getAnimations()
              .some(
                (animation) =>
                  animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity,
              )
          )
        })
        await page.evaluate(() => window.finishReply())
        await page.waitForFunction(() => window.done, null, { timeout: 8000 })
        const { frames, saved } = await page.evaluate(() => ({ frames: window.frames, saved: window.saved }))
        assert.deepEqual(await page.evaluate(() => window.sent), [{ body: REPLY, files: 0 }])
        const first = frames.findIndex((frame) => frame.copies)
        assert.ok(first >= 0, "the reply shows")
        for (const [at, frame] of frames.slice(first).entries())
          assert.equal(
            frame.copies,
            1,
            `frame ${first + at}, ${Math.round(frame.now - saved)} ms from the save: the reply shows ${frame.copies} times`,
          )
        for (const [at, frame] of frames.entries())
          assert.ok(
            frame.height >= frames[Math.max(0, at - 1)].height - TOLERANCE,
            `frame ${at}, ${Math.round(frame.now - saved)} ms from the save: the card went from ${frames[at - 1]?.height} to ${frame.height} px`,
          )
        const beforeSave = frames.findLast((frame) => !frame.saved && frame.copies === 1)
        assert.ok(beforeSave, "the waiting reply was painted before save")
        const swap = frames.filter((frame) => frame.saved)
        for (const frame of swap)
          assert.ok(
            Math.abs(frame.top - beforeSave.top) <= TOLERANCE,
            `${Math.round(frame.now - saved)} ms from the save: the reply's row moved from ${beforeSave.top} to ${frame.top}`,
          )
      },
    )
