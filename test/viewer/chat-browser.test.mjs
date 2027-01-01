import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { afterAll, beforeAll, test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { dockStyles } from "./dock-styles.mjs"

// The Chat tab with its own styles: a conversation with an agent, one poll with a single answer and one with several.
// `window.sent` holds what the chat asked Drop to save.
const root = fileURLToPath(new URL("../../", import.meta.url))
const names = [
  "ViewerChat",
  "ViewerPoll",
  "ViewerChatFace",
  "ViewerChatQuote",
  "ViewerChatEdit",
  "ViewerPageComposer",
  "ViewerChatTray",
]
const components = new Map()
const candidates = ["fixed", "size-6", "size-4!"]
let styles = dockStyles
for (const name of names) {
  const { descriptor } = parse(readFileSync(`${root}app/components/viewer/${name}.vue`, "utf8"))
  const id = `data-v-${name}`
  const code = transpileModule(compileScript(descriptor, { id, inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText
  for (const style of descriptor.styles) styles += compileStyle({ source: style.content, id, scoped: true }).code
  components.set(
    name,
    code.replace("export default", "const component =") + `\ncomponent.__scopeId = "${id}"; export default component`,
  )
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
}
const utilities = await compile(
  `@layer theme, utilities;\n@layer theme { ${readFileSync(`${root}node_modules/tailwindcss/theme.css`, "utf8")} }\n@layer utilities { @tailwind utilities; }`,
)
styles += utilities.build(candidates)

const entry = `
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  ${names.map((name) => `import ${name} from "${name}"`).join("\n")}
  import * as chat from "${root}app/utils/chat.ts"
  import * as answers from "${root}app/utils/decision-answer.ts"
  import * as swipe from "${root}app/utils/swipe.ts"
  import { useDraft } from "vite-hub/sync/vue"
  import { MARK_COLORS } from "${root}shared/utils/marker.ts"
  import { messageTime, messageTimeTitle } from "${root}app/utils/format.ts"
  const params = new URL(location.href).searchParams
  Object.assign(window, Vue, VueUse, chat, answers, swipe, { useDraft, messageTime, messageTimeTitle, MARK_COLORS, sent: [], tray: [] })
  window.useInboxDelivery = () => ({ account: () => undefined })
  window.useNotify = () => ({ alert: () => {} })
  window.injectSiteCommentFields = () => undefined
  window.useImagePicks = () => ({ files: Vue.ref([]), problem: Vue.ref(), clear: () => {}, add: () => {} })
  const draft = { scope: Vue.ref("chat"), body: Vue.ref(""), mentions: Vue.ref([]), images: window.useImagePicks() }
  window.injectReviewDraft = () => draft
  window.injectDropComments = () => ({
    user: { id: "me", name: "Me" }, people: Vue.ref([]), users: async () => [],
    addPageComment: async (body) => (window.sent.push({ body }), { value: {} }),
  })
  window.injectDrop = () => ({
    addReply: async (comment, body, files, mentions, message) => (window.sent.push({ comment, body, message }), { value: {} }),
  })
  const start = new Date().setHours(9, 0, 0, 0)
  const claude = { authorName: "Me", mine: true, agent: { name: "Claude" } }
  const message = (id, minute, body, extra) => ({
    id, messageId: "root-" + id, kind: "page", n: 0, createdAt: start + minute * 60_000, authorName: "Sam", authorImage: null, agent: null,
    mine: false, body, attachments: [], replies: [], ...extra,
  })
  const long = "A long message that fills the chat, so the first ones scroll out of sight. ".repeat(6)
  const comments = [
    message("first", 0, "The price wraps on a phone.", {
      replies: [message("fixed", 1, "Fixed, it keeps one line.", claude), message("nice", 2, "👍", { replyTo: "fixed" })],
    }),
    ...[3, 4, 5, 6].map((minute) => message("long" + minute, minute, long)),
    message("words", 8, "Too long", { kind: "text", n: 7, quote: "The price wraps", changes: null }),
    message("spot", 8, "This one", {
      kind: "area", n: 8, quote: null, changes: null,
      attachments: [{ id: "shot", filename: "screenshot.png", contentType: "image/png", url: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='90' height='60'/>" }],
    }),
    message("ship", 9, "Shall I ship it?", { ...claude, quickReplies: ["👍", "👎"] }),
  ]
  const sam = { name: "Sam" }
  const vote = (at, extra) => ({
    id: "v" + at, at, by: "Sam", question: "q", version: 1, choices: [{ option: 0, title: "Tabs" }], ...extra,
  })
  const picks = Vue.ref([null, null])
  const decisions = Vue.computed(() => [
    {
      id: "layout", question: "Which layout?",
      thread: params.has("thread") ? [{ id: "link", at: start + 480000, by: "Sam", body: "[Docs](https://example.org/)" }] : [],
      options: [{ title: "Tabs", recommended: "Recommended" }, { title: "Sidebar" }],
      ...(picks.value[0] ? { votes: [picks.value[0], vote(1), vote(2, { by: "Ana" })] } : { voters: [sam, { name: "Ana" }] }),
    },
    {
      id: "parts", question: "Which parts?", multiple: true, thread: [],
      options: [{ title: "Header" }, { title: "Footer" }, { title: "Search" }],
      ...(picks.value[1] ? { votes: [picks.value[1]] } : {}),
    },
  ])
  const chatRef = Vue.ref()
  const shown = Vue.ref(0)
  const pick = Vue.ref(params.has("pick") ? { quote: "The price wraps" } : undefined)
  const mode = Vue.ref()
  window.addEventListener("keydown", (event) => {
    if (/^[1-9]$/.test(event.key)) chatRef.value.choose(shown.value, Number(event.key) - 1)
  })
  const app = Vue.createApp({
    setup: () => () => Vue.h("div", { class: "frame" }, Vue.h(ViewerChat, {
      ref: chatRef, shown: shown.value, "onUpdate:shown": index => shown.value = index,
      comments: params.has("quiet") ? [] : comments, decisions: decisions.value, picks: picks.value,
      askedAt: start + 7 * 60_000, asker: { name: "Me", agent: { label: "Claude" } }, owner: false, version: 1,
      onAnswer: (index, value, onSaved) => {
        window.sent.push({ index, ...value })
        picks.value = picks.value.map((pick, at) =>
          at === index ? value && { ...answers.pickFrom(decisions.value[index], value, 1, "Me", pick), mine: true } : pick)
        onSaved?.(true)
      },
      unread: params.has("unread") ? new Set(["root-first", "fixed", "root-ship"]) : undefined,
      onSeen: (ids) => window.sent.push(...ids),
      pick: pick.value,
      pin: pick.value && ((body) => (window.sent.push({ pin: pick.value.quote, body }), (pick.value = undefined))),
      onUnpick: () => (pick.value = undefined),
      onOpenComment: (comment) => window.sent.push({ place: comment.n }),
    }, { tray: () => Vue.h(ViewerChatTray, {
      tools: ["box", "draw", "design"], mode: mode.value, marks: 1, moves: { undo: false, redo: false }, finishing: false,
      pen: { tip: "pen", color: "pink" },
      onMode: (next) => (mode.value = mode.value === next ? undefined : next),
      onColor: (ink) => window.tray.push(ink), onUndo: () => window.tray.push("undo"), onDone: () => window.tray.push("done"),
    }) })),
  })
  Object.assign(app.config.globalProperties, chat, answers, { messageTime, messageTimeTitle, MARK_COLORS })
  for (const [name, component] of Object.entries({ ${names.join(", ")} })) app.component(name, component)
  app.component("UiAvatar", { props: ["alt", "src"], render() { return Vue.h("i", this.alt[0]) } })
  app.component("AgentIcon", { props: ["name", "kind"], render: () => Vue.h("i", "*") })
  app.component("Icon", { render: () => Vue.h("i") })
  app.component("UiButton", { props: ["label"], render() { return Vue.h("button", this.label) } })
  app.component("LazyViewerCommentFields", { render: () => null })
  app.mount("#app")
`
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production"), "import.meta.client": "true" },
  resolve: { alias: { "#shared": `${root}shared`, "~": `${root}app` } },
  plugins: [
    {
      name: "chat-fixture",
      enforce: "pre",
      resolveId: (id) =>
        id.endsWith("chat.css")
          ? "\0empty"
          : id.endsWith("fixture")
            ? "\0fixture"
            : components.has(id)
              ? `\0${id}`
              : undefined,
      load: (id) => (id === "\0empty" ? "" : id === "\0fixture" ? entry : components.get(id.slice(1))),
    },
  ],
  build: { write: false, target: "esnext", lib: { entry: "\0fixture", formats: ["es"] } },
})
const chunks = new Map(
  (Array.isArray(bundle) ? bundle[0] : bundle).output
    .filter((item) => item.type === "chunk")
    .map((item) => [`/${item.isEntry ? "fixture.js" : item.fileName}`, item.code]),
)
const chatCss = readFileSync(`${root}node_modules/@vite-hub/ui/dist/styles/chat.css`, "utf8")
const html = `<!doctype html><style>${styles}${chatCss}
  .frame { position: fixed; inset: 0 auto 0 0; display: flex; width: 360px; height: 560px; }
</style><div id="app"></div><script type="module" src="/fixture.js"></script>`

let browser
beforeAll(async () => {
  browser = await chromium.launch()
}, 30_000)
afterAll(() => browser.close())

async function open(query = "", options = {}) {
  const page = await browser.newPage({ viewport: { width: 360, height: 560 }, ...options })
  page.setDefaultTimeout(5000)
  await page.route("**/*", (route) => {
    const code = chunks.get(new URL(route.request().url()).pathname)
    return route.fulfill(
      code ? { contentType: "text/javascript", body: code } : { contentType: "text/html", body: html },
    )
  })
  await page.goto(`https://drop.test/?${query}`)
  await page.getByRole("radiogroup", { name: "Which layout?" }).waitFor()
  return page
}
const sent = (page) => page.evaluate(() => window.sent)
const field = (page) => page.getByRole("textbox", { name: "Message" })

test("a question with one answer shows who voted first, and what they picked only after you answer", async () => {
  const page = await open("quiet")
  const poll = page.locator('[data-message="question:layout"]')
  await poll.getByRole("img", { name: "Sam and Ana", exact: true }).waitFor()
  assert.equal(await poll.getByText("2 answered").count(), 1)
  assert.equal(await poll.getByText("%").count(), 0)
  assert.equal(await poll.getByRole("button", { name: /View answers/ }).count(), 0)
  await poll.getByRole("radio", { name: "Tabs Recommended" }).waitFor()
  assert.equal(await poll.getByText("Recommended").count(), 0, "the star stands in for the word")

  await poll.getByRole("radio", { name: /Tabs/ }).focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await poll.getByRole("radio", { name: /Sidebar/, checked: true }).waitFor()
  assert.deepEqual(await poll.locator(".share").allTextContents(), ["67%", "33%"])
  await poll.getByRole("img", { name: "Sam and Ana", exact: true }).waitFor()
  await poll.getByRole("button", { name: "View answers (3)" }).click()
  assert.deepEqual(await poll.locator("h5").allInnerTexts(), ["Tabs\n67%", "Sidebar\n33%"])
  const rows = await poll.locator("li").evaluateAll((items) => items.map((item) => item.offsetHeight))
  assert.deepEqual(rows, [30, 30, 30], "a name and its time fit on one line")
  await poll.getByRole("button", { name: "Back to the question" }).click()
  await poll.getByRole("radio", { name: /Tabs/ }).waitFor()
}, 30_000)

test("a question reply keeps its Markdown link in chat", async () => {
  const page = await open("thread")
  assert.equal(await page.getByRole("link", { name: "Docs" }).getAttribute("href"), "https://example.org/")
}, 30_000)

test("a question with several answers waits for Send, and hides the count when nobody else voted", async () => {
  const page = await open("quiet")
  const poll = page.getByRole("group", { name: "Which parts?" })
  await poll.getByRole("checkbox", { name: "Search" }).click()
  await page.keyboard.press("1")
  assert.equal(await poll.getByRole("checkbox", { name: "Header" }).getAttribute("aria-checked"), "true")
  assert.deepEqual(await sent(page), [])
  await page.getByRole("button", { name: "Send 2 answers" }).click()
  const [answer] = await sent(page)
  assert.deepEqual([answer.index, answer.options], [1, [0, 2]])
  await page.getByRole("button", { name: /^Send \d/ }).waitFor({ state: "detached" })
  assert.equal(await page.getByRole("button", { name: /View answers/ }).count(), 0)
}, 30_000)

test("Reply quotes the message, Escape cancels it, and the reply names that message", async () => {
  const page = await open("pick")
  const reply = page.getByRole("button", { name: "Reply to: Fixed, it keeps one line." })
  await reply.focus()
  await reply.evaluate(async (button) => {
    await Promise.all(button.getAnimations().map((animation) => animation.finished))
  })
  assert.equal(await reply.evaluate((button) => getComputedStyle(button).opacity), "1")
  await page.keyboard.press("Enter")
  const cancel = page.getByRole("button", { name: "Cancel the reply" })
  await cancel.waitFor()
  assert.equal(await page.locator(".picked").count(), 0)
  assert.equal(await field(page).evaluate((element) => element === document.activeElement), true)
  await page.keyboard.press("Escape")
  await cancel.waitFor({ state: "detached" })
  await field(page).fill("On the whole drop")
  await field(page).press("Enter")

  await reply.focus()
  await page.keyboard.press("Enter")
  await field(page).fill("Thanks")
  await field(page).press("Enter")
  await cancel.waitFor({ state: "detached" })
  assert.deepEqual(await sent(page), [
    { body: "On the whole drop" },
    { comment: "first", body: "Thanks", message: "fixed" },
  ])
}, 30_000)

test("a reply to a question is an answer in your own words", async () => {
  const page = await open("quiet")
  await page.getByRole("button", { name: "Reply to: Which layout?" }).focus()
  await page.keyboard.press("Enter")
  await field(page).fill("Neither, use a menu")
  await field(page).press("Enter")
  await page.getByRole("button", { name: "Cancel the reply" }).waitFor({ state: "detached" })
  const [answer] = await sent(page)
  assert.deepEqual([answer.index, answer.options, answer.text], [0, [], "Neither, use a menu"])
}, 30_000)

test("a quote goes to the original message and lights it up", async () => {
  const page = await open()
  const original = page.locator('[data-message="fixed"]')
  assert.equal(await original.evaluate((element) => element.getBoundingClientRect().bottom < 0), true)
  await page.locator('[data-message="nice"] .quote').click()
  await page.locator('[data-message="fixed"][data-flash]').waitFor()
  const box = await original.boundingBox()
  assert.ok(box.y >= 0 && box.y + box.height <= 560)
  await page.locator("[data-flash]").waitFor({ state: "detached" })
}, 30_000)

test("one name and one logo per run, and text on one line down the left", async () => {
  const page = await open()
  const left = await page.locator(".message:not(.own) :is(.name, .body, h4, .title)").evaluateAll((parts) =>
    parts
      .filter((part) => !part.closest(".big, .option"))
      .map((part) => {
        const range = document.createRange()
        range.selectNodeContents(part)
        return Math.round(range.getClientRects()[0].left)
      }),
  )
  assert.equal(new Set(left).size, 1, `${left}`)
  const run = page.locator('[data-message="nice"], [data-message^="long"]')
  assert.equal(await run.locator(".name").count(), 1)
  assert.equal(
    await run.locator(".self-end i").evaluateAll((faces) => faces.filter((face) => face.textContent).length),
    1,
  )
}, 30_000)

test("one click on an emoji answers the agent's last message", async () => {
  const page = await open()
  await page.getByRole("group", { name: "Quick replies" }).getByRole("button", { name: "Send 👍" }).click()
  assert.deepEqual(await sent(page), [{ comment: "ship", body: "👍", message: undefined }])
}, 30_000)

test("quick replies are small, and a finger still gets 44px", async () => {
  const size = (page, pseudo) =>
    page
      .locator(".chips button")
      .first()
      .evaluate((button, pseudo) => {
        const { width, height } = getComputedStyle(button, pseudo)
        return [parseFloat(width), parseFloat(height)]
      }, pseudo)
  assert.deepEqual(await size(await open()), [38, 26])
  const phone = await open("", { hasTouch: true, isMobile: true })
  assert.deepEqual(await size(phone), [38, 26])
  assert.deepEqual(await size(phone, "::after"), [44, 44])
}, 30_000)

test("on a phone, a drag to the right starts a reply and a short one doesn't", async () => {
  const page = await open("quiet", { hasTouch: true, isMobile: true })
  const client = await page.context().newCDPSession(page)
  const { x, y } = await page.locator('[data-message="question:layout"] h4').boundingBox()
  const drag = async (by) => {
    const at = (dx) => [{ x: x + 20 + dx, y: y + 8 }]
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) })
    for (let dx = 10; dx <= by; dx += 10)
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(dx) })
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  const cancel = page.getByRole("button", { name: "Cancel the reply" })
  await drag(30)
  assert.equal(await cancel.count(), 0)
  await drag(90)
  await cancel.waitFor()
  const small = await page
    .locator("button:visible")
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => !button.closest(".tools, .tray, [data-page-composer]") && button.offsetHeight < 44)
        .map((button) => button.outerHTML),
    )
  assert.deepEqual(small, [])
}, 30_000)

test("what you picked waits over the message and goes with it, or leaves with its X", async () => {
  const page = await open("pick")
  const remove = page.getByRole("button", { name: "Remove what you picked" })
  await remove.waitFor()
  await field(page).fill("Shorter")
  await field(page).press("Enter")
  await remove.waitFor({ state: "detached" })
  assert.deepEqual(await sent(page), [{ pin: "The price wraps", body: "Shorter" }])

  const other = await open("pick")
  await other.getByRole("button", { name: "Remove what you picked" }).click()
  await field(other).fill("On the whole drop")
  await field(other).press("Enter")
  assert.deepEqual(await sent(other), [{ body: "On the whole drop" }])
}, 30_000)

test("a message shows the words or the picture it is about, and a click goes there", async () => {
  const page = await open()
  await page.getByRole("button", { name: "Show where: Comment #7" }).click()
  const picture = page.getByRole("button", { name: "Show where: Comment #8" })
  assert.equal(await picture.locator("img").count(), 1)
  assert.equal(await page.locator('[data-message="spot"] img').count(), 1, "the picture shows once")
  await picture.click()
  assert.deepEqual(await sent(page), [{ place: 7 }, { place: 8 }])
}, 30_000)

test("the tray sits behind the message box, and Draw brings its colors, Undo and Attach", async () => {
  const page = await open()
  const tray = page.getByRole("group", { name: "Point at the page" })
  const [behind, box] = await Promise.all([tray.boundingBox(), page.locator("[data-page-composer]").boundingBox()])
  assert.ok(behind.y + behind.height > box.y, "the box covers its lower edge")
  const draw = tray.getByRole("button", { name: "Draw" })
  await draw.click()
  assert.equal(await draw.getAttribute("aria-pressed"), "true")
  await tray.getByRole("button", { name: "Blue ink" }).click()
  await tray.getByRole("button", { name: "Undo" }).click()
  await tray.getByRole("button", { name: "Attach" }).click()
  assert.deepEqual(await page.evaluate(() => window.tray), ["blue", "undo", "done"])
  await tray.getByRole("button", { name: "Design" }).click()
  assert.equal(await tray.getByRole("button", { name: "Blue ink" }).count(), 0)
}, 30_000)

test("Chat acknowledges visible unread roots and replies as they scroll into view", async () => {
  const page = await open("unread")
  await page.locator('[data-message="ship"]').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.sent.includes("root-ship"))
  await page.locator('[data-message="first"]').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.sent.includes("root-first") && window.sent.includes("fixed"))
  assert.deepEqual([...new Set(await sent(page))].sort(), ["fixed", "root-first", "root-ship"])
}, 30_000)
