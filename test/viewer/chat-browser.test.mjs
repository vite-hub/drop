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
  "ViewerChatScroll",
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
  Object.assign(window, Vue, VueUse, chat, answers, swipe, { useDraft, messageTime, messageTimeTitle, MARK_COLORS, sent: [], read: [], tray: [] })
  window.useInboxDelivery = () => ({ account: () => undefined })
  window.useNotify = () => ({ alert: () => {} })
  window.injectSiteCommentFields = () => undefined
  window.useImagePicks = () => {
    const files = Vue.ref([])
    return { files, problem: Vue.ref(), clear: () => (files.value = []), add: (more) => (files.value = [...files.value, ...more]) }
  }
  const kept = new Map()
  const draft = { scope: Vue.ref("a"), persist: (body, clear, id) => {
    body.value = kept.get(id) ?? ""
    Vue.watch(body, (text) => kept.set(id, text), { flush: "sync" })
  }, body: Vue.ref(""), mentions: Vue.ref([]), images: window.useImagePicks() }
  window.injectReviewDraft = () => draft
  window.injectDropComments = () => ({
    user: { id: "me", name: "Me" }, people: Vue.ref([]), users: async () => [],
    addPageComment: async (body) => (window.sent.push({ body }), { value: {} }),
  })
  window.injectDrop = () => ({
    addReply: async (comment, body, files, mentions, message) => {
      window.sent.push({ comment, body, message, ...(files.length ? { files: files.map(({ name }) => name) } : {}) })
      if (threads) comments.value.find(({ id }) => id === comment).replies.push(say("sent" + window.sent.length, 0, { body, mine: true, replyTo: message, createdAt: Date.now() }))
      return { value: {} }
    },
  })
  const start = new Date().setHours(9, 0, 0, 0) - 86_400_000
  const claude = { authorName: "Me", mine: true, agent: { name: "Claude" } }
  const message = (id, minute, body, extra) => ({
    id, messageId: params.has("unread") ? "root-" + id : undefined, kind: "page", n: 0, createdAt: start + minute * 60_000, authorName: "Sam", authorImage: null, agent: null,
    mine: false, body, attachments: [], replies: [], ...extra,
  })
  const long = "A long message that fills the chat, so the first ones scroll out of sight. ".repeat(6)
  const threads = params.has("threads")
  const say = (id, minute, extra) => message(id, minute, "Reply " + id, extra)
  const written = [
    message("first", 0, "The price wraps on a phone.", {
      replies: [message("fixed", 1, "Fixed, it keeps one line.", claude), message("nice", 2, "👍", { replyTo: "fixed" })],
    }),
    ...[3, 4, 5, 6].map((minute) => message("long" + minute, minute, long)),
    message("words", 8, "Too long", {
      kind: "text", n: 7, quote: "The price wraps", changes: null, replies: threads ? [say("w1", 11)] : [],
    }),
    message("spot", 8, "This one", {
      kind: "area", n: 8, quote: null, changes: null,
      attachments: [{ id: "shot", filename: "screenshot.png", contentType: "image/png", url: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='90' height='60'/>" }],
    }),
    message("ship", 9, "Shall I ship it?", { ...claude, quickReplies: ["👍", "👎"] }),
    ...(threads ? [message("talk", 10, "Which name?", {
      messageId: "talk-message", threadedAt: start + 12 * 60_000,
      replies: [say("flat", 11), say("t1", 12), say("t2", 13), say("t3", 14, { authorName: "Ana" })],
    })] : []),
  ]
  const comments = Vue.ref(params.has("cached") ? written.slice(0, 1) : params.has("slow") ? [] : written)
  const unread = Vue.ref(new Set(params.has("unread") ? ["root-first", "fixed", "root-ship"] : threads ? ["talk-message", "t2", "t3", "w1"] : []))
  const sam = { name: "Sam" }
  const vote = (at, extra) => ({
    id: "v" + at, at, by: "Sam", question: "q", version: 1, choices: [{ option: 0, title: "Tabs" }], ...extra,
  })
  const picks = Vue.ref([null, null])
  const decisions = Vue.computed(() => [
    {
      id: "layout", question: "Which layout?",
      thread: params.has("thread") ? [{ id: "link", mine: params.has("mine"), at: start + 480000, by: "Sam", body: "[Docs](https://example.org/)" }] : [],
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
  const opened = Vue.ref([])
  const tab = Vue.ref("")
  const threadRefs = Vue.reactive(new Map())
  const openThread = async (id, take) => {
    const written = take?.(threadRefs.get(id)?.fileCount)
    if (take && !written) return
    if (!opened.value.includes(id)) opened.value = [...opened.value, id]
    tab.value = id
    await Vue.nextTick()
    if (written) threadRefs.get(id).restore(written)
    threadRefs.get(id).focus()
  }
  const show = async (id) => {
    const item = chat
      .chatItems({ comments: comments.value, decisions: [], askedAt: 0, asker: { name: "" }, owner: false })
      .find((item) => item.id === id)
    const thread = item.thread ?? (item.threaded && id === item.reply.comment ? id : undefined)
    if (thread) await openThread(thread)
    else tab.value = ""
    return (thread ? threadRefs.get(thread) : chatRef.value).show(id)
  }
  const shown = Vue.ref(0)
  const pick = Vue.ref(params.has("pick") ? { quote: "The price wraps" } : undefined)
  const mode = Vue.ref()
  window.addEventListener("keydown", (event) => {
    if (/^[1-9]$/.test(event.key)) window.claimed = chatRef.value.choose(shown.value, Number(event.key) - 1)
  })
  window.chat = {
    show,
    back: () => {
      tab.value = ""
      return Vue.nextTick(() => chatRef.value.focus())
    },
    load: () => (comments.value = written),
    without: (id) => (comments.value = written.filter((comment) => comment.id !== id)),
    fail: () => chatRef.value.fail(),
    mention: (id) => (unread.value = new Set([...unread.value, id])),
    receive: (id, to) => {
      const late = say(id, 0, { body: long, createdAt: Date.now() })
      if (to) comments.value.find((comment) => comment.id === to).replies.push(late)
      else comments.value.push(late)
      unread.value = new Set([...unread.value, id])
    },
  }
  const shared = () => ({
      comments: params.has("quiet") ? [] : comments.value, unread: unread.value,
      askedAt: start + 7 * 60_000, asker: { name: "Me", agent: { label: "Claude" } }, owner: false, version: 1,
      replyIn: (thread, body, files, mentions) => window.injectDrop().addReply(thread, body, files, mentions, thread),
      onRead: (messages) => {
        window.read.push(messages)
        unread.value = new Set([...unread.value].filter((id) => !messages.includes(id)))
      },
      onOpenComment: (comment) => window.sent.push({ place: comment.n }),
      onShow: show,
  })
  const view = (id, child) => Vue.h("div", { key: id, class: "view", "data-view": id, style: tab.value === id ? "" : "display: none" }, [child])
  const app = Vue.createApp({
    setup: () => () => Vue.h("div", { class: "frame" }, [view("", Vue.h(ViewerChat, {
      ...shared(), onOpenThread: openThread,
      ref: chatRef, shown: shown.value, "onUpdate:shown": index => shown.value = index,
      decisions: decisions.value, picks: picks.value,
      onAnswer: (index, value, onSaved) => {
        window.sent.push({ index, ...value })
        picks.value = picks.value.map((pick, at) =>
          at === index ? value && { ...answers.pickFrom(decisions.value[index], value, 1, "Me", pick), mine: true } : pick)
        onSaved?.(true)
      },
      pick: pick.value,
      pin: pick.value && ((body) => (window.sent.push({ pin: pick.value.quote, body }), (pick.value = undefined))),
      onUnpick: () => (pick.value = undefined),
    }, { tray: ({ news }) => Vue.h(ViewerChatTray, {
      news,
      tools: ["box", "draw", "design"], mode: mode.value, marks: 1, moves: { undo: false, redo: false }, finishing: false,
      pen: { tip: "pen", color: "pink" },
      onMode: (next) => (mode.value = mode.value === next ? undefined : next),
      onColor: (ink) => window.tray.push(ink), onUndo: () => window.tray.push("undo"), onDone: () => window.tray.push("done"),
    }) })),
    ...opened.value.filter((id) => comments.value.some((comment) => comment.id === id)).map((id) => view(id, Vue.h(ViewerChat, {
      ...shared(), thread: id, decisions: [], picks: [],
      ref: (chat) => (chat ? threadRefs.set(id, chat) : threadRefs.delete(id)),
    })))]),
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
  .view { display: flex; flex: 1; min-width: 0; min-height: 0; }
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
const back = (page) => page.evaluate(() => window.chat.back())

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
  await page.waitForFunction(() => {
    const viewport = document.querySelector('[data-view=""] [data-slot="message-scroller-viewport"]')
    return viewport.scrollTop > 0 && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 2
  })
  const reply = page.getByRole("button", { name: "Reply to: Fixed, it keeps one line." })
  await reply.focus()
  const tools = page.locator(".tools", { has: reply })
  await tools.evaluate(async (bar) => {
    await Promise.all(bar.getAnimations().map((animation) => animation.finished))
  })
  assert.equal(await tools.evaluate((bar) => getComputedStyle(bar).opacity), "1")
  const topOfButton = await reply.evaluate((button) => {
    const { left, top, width } = button.getBoundingClientRect()
    return document.elementFromPoint(left + width / 2, top + 2)?.closest("button") === button
  })
  assert.equal(topOfButton, true)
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

test("switching pages clears the quote before sending a restored draft", async () => {
  const page = await open()
  await page.getByRole("button", { name: "Reply to: Fixed, it keeps one line." }).press("Enter")
  await page.getByRole("button", { name: "Cancel the reply" }).waitFor()
  await page.evaluate(() => {
    const draft = window.injectReviewDraft()
    draft.scope.value = "b"
    draft.body.value = "Page B"
  })
  await field(page).press("Enter")
  assert.deepEqual(await sent(page), [{ body: "Page B" }])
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
  await page.locator("[data-at-end]").waitFor()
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

  const retry = await open("pick")
  await field(retry).fill("Shorter")
  await retry.evaluate(() => window.chat.fail())
  await retry.getByText("Couldn't send. Try again.").waitFor()
  await field(retry).press("Enter")
  await retry.getByText("Couldn't send. Try again.").waitFor({ state: "detached" })
  await retry.close()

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

const threadField = (page) => page.getByRole("textbox", { name: "Reply in the thread" })
const shownIds = (page) =>
  page.locator("[data-message]:visible").evaluateAll((messages) => messages.map((message) => message.dataset.message))

test("a thread shows as one line under its message, and opening it reads only its replies", async () => {
  const page = await open("threads")
  const main = await shownIds(page)
  assert.deepEqual(
    ["talk", "flat", "t1", "t2", "w1"].map((id) => main.includes(id)),
    [true, true, false, false, false],
  )
  assert.deepEqual(await page.evaluate(() => window.read), [["talk-message"]], "a reply nobody saw stays unread")
  const line = page.getByRole("button", { name: /3 replies/ })
  assert.match(await line.innerText(), /2 new/)

  await line.click()
  await threadField(page).waitFor()
  assert.deepEqual(await shownIds(page), ["talk", "t1", "t2", "t3"])
  await page.waitForFunction(() => window.read.length === 2)
  assert.deepEqual(await page.evaluate(() => window.read), [["talk-message"], ["t2", "t3"]])
  assert.equal(await page.locator(".new:visible").count(), 1)
  assert.equal(await page.locator(".new:visible ~ [data-message]").getAttribute("data-message"), "t2")
  assert.equal(await threadField(page).evaluate((element) => element === document.activeElement), true)

  await threadField(page).fill("The short one")
  await page.keyboard.press("Enter")
  await page.locator('[data-message^="sent"]').waitFor()
  assert.deepEqual(await sent(page), [{ comment: "talk", body: "The short one", message: "talk" }])

  await back(page)
  await field(page).waitFor()
  assert.match(await line.or(page.getByRole("button", { name: /4 replies/ })).innerText(), /4 replies/)
}, 30_000)

test("a new mention on a read reply makes its thread unread again", async () => {
  const page = await open("threads")
  const line = page.getByRole("button", { name: /3 replies/ })
  await line.click()
  await page.waitForFunction(() => window.read.length === 2)
  await back(page)
  await field(page).waitFor()
  await page.evaluate(() => window.chat.mention("t2"))
  await line.filter({ hasText: "1 new" }).click()
  await page.waitForFunction(() => window.read.length === 3)
  assert.deepEqual(await page.evaluate(() => window.read.at(-1)), ["t2"])
}, 30_000)

test("above the message, new replies in threads have one button that opens the thread", async () => {
  const page = await open("threads")
  await page.getByRole("button", { name: "3 new replies in 2 threads" }).click()
  await page.waitForFunction(() => window.read.length === 2)
  await back(page)
  await field(page).waitFor()
  await page.getByRole("button", { name: /new repl(y|ies) in a thread/ }).click()
  await page.waitForFunction(() => window.read.length === 3)
  await back(page)
  await field(page).waitFor()
  assert.equal(await page.locator(".tray .news").count(), 0)
  assert.equal(await page.locator(".badge").count(), 0)
}, 30_000)

test("Thread on a message starts one, and what you were writing in each place waits there", async () => {
  const page = await open("threads")
  await field(page).fill("For everyone")
  await page.getByRole("button", { name: "Start a thread from: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  assert.deepEqual(await shownIds(page), ["first"])
  await threadField(page).fill("Half a reply")
  await back(page)
  assert.equal(await field(page).inputValue(), "For everyone")
  await page.getByRole("button", { name: /3 replies/ }).click()
  assert.equal(await threadField(page).inputValue(), "", "another thread has its own box")
  await back(page)
  await page.getByRole("button", { name: "Start a thread from: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  assert.equal(await threadField(page).inputValue(), "Half a reply")
  await page.keyboard.press("Enter")
  await page.locator('[data-message^="sent"]').waitFor()
  assert.deepEqual(await sent(page), [{ comment: "first", body: "Half a reply", message: "first" }])
}, 30_000)

const inSight = (page, id) =>
  page.locator(`[data-message="${id}"]:visible`).evaluate((element) => {
    const box = element.getBoundingClientRect()
    const log = element.closest('[data-slot="message-scroller-viewport"]').getBoundingClientRect()
    return box.top < log.bottom && box.bottom > log.top
  })
const settle = (page) => page.waitForTimeout(150)

test("what arrives while you read further up stays unread until you reach the end", async () => {
  const page = await open("threads")
  const read = () => page.evaluate(() => window.read.flat())
  await page.locator('[data-view=""] [data-slot="message-scroller-viewport"]').hover()
  await page.mouse.wheel(0, -300)
  await page.getByRole("button", { name: "Scroll to the newest message" }).waitFor()
  await page.evaluate(() => window.chat.receive("late"))
  await page.locator('.new ~ [data-message="late"]').waitFor({ state: "attached" })
  await settle(page)
  assert.deepEqual(await read(), ["talk-message"])
  await page.getByRole("button", { name: "Scroll to the newest message" }).click()
  await page.waitForFunction(() => window.read.flat().includes("late"))
  await page.evaluate(() => window.chat.receive("next"))
  await page.waitForFunction(() => window.read.flat().includes("next"))
  await settle(page)
  assert.equal(await inSight(page, "next"), true, "at the end, the chat follows")
}, 30_000)

test("dragging up a little at a time with a finger holds your place", async () => {
  const page = await open("threads", { hasTouch: true })
  const viewport = page.locator('[data-view=""] [data-slot="message-scroller-viewport"]')
  await viewport.evaluate((element) => (element.scrollTop = element.scrollHeight))
  await settle(page)
  const client = await page.context().newCDPSession(page)
  const touch = (type, y) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 180, y }] })
  await touch("touchStart", 120)
  for (let y = 148; y <= 400; y += 28) {
    await touch("touchMove", y)
    await page.waitForTimeout(20)
  }
  await settle(page)
  await touch("touchEnd")
  await page.waitForTimeout(400)
  const place = async () => Math.round((await page.locator('[data-view=""] [data-message="ship"]').boundingBox()).y)
  const before = await place()
  await page.evaluate(() => window.chat.receive("late"))
  await settle(page)
  assert.equal(await place(), before)
  assert.equal(await inSight(page, "late"), false)
  assert.equal(await page.evaluate(() => window.read.flat().includes("late")), false)
}, 30_000)

test("opening a long thread reads only the visible replies", async () => {
  const page = await open("threads")
  await page.evaluate(() => {
    for (const id of ["r1", "r2", "r3", "r4", "r5"]) window.chat.receive(id, "talk")
  })
  await page.getByRole("button", { name: /8 replies/ }).click()
  await settle(page)
  assert.equal(await inSight(page, "t2"), true)
  assert.equal(await page.evaluate(() => window.read.flat().includes("r5")), false)
  await page.evaluate(() => window.chat.show("r5"))
  await settle(page)
  assert.equal(await page.evaluate(() => window.read.flat().includes("r5")), true)
}, 30_000)

test("a link to an old message stays on it when more arrives, in the chat and in a long thread", async () => {
  const page = await open("threads")
  await page.evaluate(() => window.chat.show("first"))
  await settle(page)
  await page.evaluate(() => window.chat.receive("late"))
  await settle(page)
  assert.equal(await inSight(page, "first"), true)
  await page.evaluate(() => {
    for (const id of ["r1", "r2", "r3", "r4", "r5"]) window.chat.receive(id, "talk")
  })
  await page.evaluate(() => window.chat.show("t1"))
  await settle(page)
  assert.equal(await inSight(page, "t1"), true)
  assert.equal(await inSight(page, "r5"), false)
  assert.equal(await page.evaluate(() => window.read.flat().includes("r5")), false)
}, 30_000)

test("opening chat reads the visible part of a backlog and leaves the rest for scrolling", async () => {
  const page = await open("threads")
  const frame = page.locator(".frame")
  await settle(page)
  await frame.evaluate((element) => (element.style.display = "none"))
  await settle(page)
  await page.evaluate(() => {
    window.chat.mention("flat")
    for (const id of ["a", "b", "c", "d", "last"]) window.chat.receive(id)
  })
  await settle(page)
  await frame.evaluate((element) => (element.style.display = ""))
  await page.waitForFunction(() => window.read.flat().includes("flat"))
  await settle(page)
  await page.evaluate(() => {
    window.read.length = 0
    window.chat.mention("flat")
  })
  await page.waitForFunction(() => window.read.flat().includes("flat"))
  assert.equal(await inSight(page, "last"), false)
  assert.equal(await page.evaluate(() => window.read.flat().includes("last")), false)
  await page.getByRole("button", { name: "Scroll to the newest message" }).click()
  await page.waitForFunction(() => window.read.flat().includes("last"))
}, 30_000)

test("a link at the end of chat leaves offscreen replies unread", async () => {
  const page = await open("threads")
  const frame = page.locator(".frame")
  await settle(page)
  await frame.evaluate((element) => (element.style.display = "none"))
  await settle(page)
  await page.evaluate(() => {
    window.read.length = 0
    window.chat.mention("flat")
    for (const id of ["a", "b", "c", "d", "last"]) window.chat.receive(id)
    void window.chat.show("last")
  })
  await settle(page)
  await frame.evaluate((element) => (element.style.display = ""))
  await page.locator('[data-message="last"][data-flash]').waitFor()
  await settle(page)
  assert.equal(await inSight(page, "flat"), false)
  const read = await page.evaluate(() => window.read.flat())
  assert.ok(read.includes("last"))
  assert.ok(!read.includes("flat"))
  assert.ok(!read.includes("a"))
  await page.locator('[data-message="last"][data-flash]').waitFor({ state: "detached" })
  await page.evaluate(() => window.chat.receive("later"))
  await page.waitForFunction(() => window.read.flat().includes("later"))
  await settle(page)
  assert.equal(await inSight(page, "later"), true)
  await page.evaluate(() => window.chat.mention("nice"))
  await settle(page)
  assert.equal(await page.evaluate(() => window.read.flat().includes("nice")), false)
  assert.equal(await page.evaluate(() => window.read.flat().includes("flat")), false)
}, 30_000)

test("a link to a thread's reply from the closed chat leaves the chat's new messages unread", async () => {
  const page = await open("threads")
  const frame = page.locator(".frame")
  await settle(page)
  await frame.evaluate((element) => (element.style.display = "none"))
  await settle(page)
  await page.evaluate(() => {
    window.read.length = 0
    window.chat.receive("late")
    void window.chat.show("t1")
  })
  await settle(page)
  await frame.evaluate((element) => (element.style.display = ""))
  await page.locator('[data-message="t1"][data-flash]').waitFor()
  assert.deepEqual(await page.evaluate(() => window.read), [["t2", "t3"]])
}, 30_000)

test("opening on something unread still follows what arrives next", async () => {
  const page = await open("threads")
  await page.locator('.new ~ [data-message="talk"]').waitFor()
  await settle(page)
  await page.evaluate(() => window.chat.receive("late"))
  await page.waitForFunction(() => window.read.flat().includes("late"))
  await settle(page)
  assert.equal(await inSight(page, "late"), true)
}, 30_000)

test("what you send in a thread is in sight, even when you were further up", async () => {
  const page = await open("threads")
  await page.evaluate(() => {
    for (const id of ["r1", "r2", "r3", "r4", "r5"]) window.chat.receive(id, "talk")
  })
  await page.evaluate(() => window.chat.show("t1"))
  await settle(page)
  assert.equal(await inSight(page, "r5"), false)
  await threadField(page).fill("Mine")
  await page.getByRole("button", { name: "Send comment" }).locator("visible=true").click()
  await page.locator('[data-message^="sent"]:visible').waitFor()
  await settle(page)
  assert.equal(await inSight(page, "sent1"), true)
}, 30_000)

test("coming back to the tab keeps your place and leaves what is below unread", async () => {
  const page = await open("threads")
  await page.evaluate(() => window.chat.show("first"))
  await settle(page)
  const look = (state) =>
    page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }, state)
  await look("hidden")
  await page.evaluate(() => window.chat.receive("late"))
  await look("visible")
  await page.locator('.new ~ [data-message="late"]').waitFor({ state: "attached" })
  await settle(page)
  assert.equal(await inSight(page, "first"), true)
  assert.equal(await page.evaluate(() => window.read.flat().includes("late")), false)
}, 30_000)

test("a link to the message a thread started from keeps that thread open", async () => {
  const page = await open("threads")
  await page.getByRole("button", { name: /3 replies/ }).click()
  await page.evaluate(() => window.chat.show("talk"))
  await page.locator('[data-message="talk"][data-flash]:visible').waitFor()
  assert.deepEqual(await shownIds(page), ["talk", "t1", "t2", "t3"])
}, 30_000)

test.each([
  ["threads&slow", "none"],
  ["threads&slow&cached", "an older copy"],
])(
  "messages that load after the chat opens on %s (%s) get the New line, and a read thread loses its count at once",
  async (query) => {
    const page = await open(query)
    await page.evaluate(() => window.chat.load())
    await page.locator('.new ~ [data-message="talk"]').waitFor()
    await page.getByRole("button", { name: /3 replies/ }).click()
    await page.waitForFunction(() => window.read.length === 2)
    await back(page)
    await field(page).waitFor()
    assert.equal(
      await page
        .getByRole("button", { name: /3 replies/ })
        .locator(".badge")
        .count(),
      0,
    )
    assert.deepEqual(await page.evaluate(() => window.read), [["talk-message"], ["t2", "t3"]])
  },
  30_000,
)

test("a thread that goes away and comes back keeps its own box and what you wrote there", async () => {
  const page = await open("threads")
  await page.getByRole("button", { name: /3 replies/ }).click()
  await threadField(page).fill("Half a reply")
  await back(page)
  await page.getByRole("button", { name: "Start a thread from: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  await back(page)
  await page.evaluate(() => window.chat.without("talk"))
  await page.locator('[data-message="talk"]').first().waitFor({ state: "detached" })
  await page.evaluate(() => window.chat.load())
  await page.getByRole("button", { name: /3 replies/ }).click()
  await page.waitForFunction(
    () => document.activeElement.checkVisibility() && document.activeElement.matches("textarea"),
  )
  assert.equal(await page.evaluate(() => document.activeElement.value), "Half a reply")
}, 30_000)

test("a reply from before the thread offers the thread, as that is where an answer to it goes", async () => {
  const page = await open("threads")
  assert.equal(await page.getByRole("button", { name: "Reply to: Reply flat" }).count(), 0)
  await page.getByRole("button", { name: "Reply in the thread of: Reply flat" }).focus()
  await page.keyboard.press("Enter")
  assert.deepEqual(await shownIds(page), ["talk", "t1", "t2", "t3"])
}, 30_000)

test("sending an earlier quote opens the thread that started while it was drafted", async () => {
  const page = await open("threads")
  await page.getByRole("button", { name: "Reply to: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  await field(page).fill("Earlier quote")
  await page.getByRole("button", { name: "Start a thread from: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  await threadField(page).fill("Start here")
  await page.keyboard.press("Enter")
  await page.locator('[data-message="sent1"]:visible').waitFor()
  await back(page)
  assert.equal(await field(page).inputValue(), "Earlier quote")
  await field(page).press("Enter")
  await page.locator('[data-message="sent2"]:visible').waitFor()
  assert.deepEqual((await sent(page))[1], { comment: "first", body: "Earlier quote", message: "first" })
}, 30_000)

test("moving too many pictures keeps both drafts intact", async () => {
  const page = await open("threads", { hasTouch: true, isMobile: true })
  const picture = (name) => ({
    name,
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  })
  const start = page.getByRole("button", { name: "Start a thread from: The price wraps on a phone." })
  await start.focus()
  await page.keyboard.press("Enter")
  await threadField(page).fill("Thread draft")
  const inputs = page.locator('input[type="file"]')
  await inputs.last().setInputFiles(["a.png", "b.png", "c.png", "d.png"].map(picture))
  await back(page)
  await page.getByRole("button", { name: "Reply to: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  await field(page).fill("Chat draft")
  await inputs.first().setInputFiles(picture("extra.png"))
  await page.getByRole("button", { name: "Reply in a thread instead" }).click()
  await page.getByText(/Remove images before moving/).waitFor()
  assert.equal(await field(page).inputValue(), "Chat draft")
  await start.focus()
  await page.keyboard.press("Enter")
  assert.equal(await threadField(page).inputValue(), "Thread draft")
}, 30_000)

test("a reply moved to a thread takes its text and pictures along", async () => {
  const page = await open("threads", { hasTouch: true, isMobile: true })
  await page.getByRole("button", { name: "Reply to: The price wraps on a phone." }).focus()
  await page.keyboard.press("Enter")
  await field(page).fill("Like this")
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "wrap.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    })
  await page.getByRole("button", { name: "Reply in a thread instead" }).click()
  assert.equal(await threadField(page).inputValue(), "Like this")
  await page.getByRole("button", { name: "Send comment" }).locator("visible=true").click()
  await page.locator('[data-message^="sent"]:visible').waitFor()
  assert.deepEqual(await sent(page), [{ comment: "first", body: "Like this", message: "first", files: ["wrap.png"] }])
  await back(page)
  assert.equal(await field(page).inputValue(), "")
}, 30_000)

test("a touch user can edit their own decision message", async () => {
  const page = await open("thread&mine", { hasTouch: true, isMobile: true })
  await page.getByRole("button", { name: "Edit your message" }).tap()
  await page.getByRole("textbox", { name: "Edit your message" }).waitFor()
}, 30_000)

test("going back leaves the chat where it was, and a link to a reply opens its thread", async () => {
  const page = await open("threads")
  const viewport = page.locator('[data-view=""] [data-slot="message-scroller-viewport"]')
  const words = page.getByRole("button", { name: /1 reply/ })
  await words.scrollIntoViewIfNeeded()
  await viewport.hover()
  const start = await viewport.evaluate((element) => element.scrollTop)
  await page.mouse.wheel(0, -60)
  await page.waitForFunction(
    ([element, top]) => element.scrollTop === top - 60,
    [await viewport.elementHandle(), start],
  )
  const before = start - 60
  await page.evaluate(() => window.chat.receive("late"))
  await page.locator('.new ~ [data-message="late"]').waitFor({ state: "attached" })
  await page.evaluate(() => {
    for (const id of ["more1", "more2", "more3", "more4"]) window.chat.receive(id)
  })
  await words.click()
  await threadField(page).waitFor()
  await settle(page)
  await back(page)
  await field(page).waitFor()
  await settle(page)
  assert.equal(await viewport.evaluate((element) => element.scrollTop), before)
  assert.equal(await page.evaluate(() => window.read.flat().includes("late")), false)

  await viewport.hover()
  await page.mouse.wheel(0, 10000)
  await page.waitForFunction(() => window.read.flat().includes("more4"))
  await settle(page)
  assert.equal(await inSight(page, "more4"), true)

  await page.evaluate(() => window.chat.show("t1"))
  await page.locator('[data-message="t1"][data-flash]').waitFor()
  assert.deepEqual(await shownIds(page), ["talk", "t1", "t2", "t3"])
}, 30_000)

test("Chat acknowledges visible unread roots and replies as they scroll into view", async () => {
  const page = await open("unread")
  await page.waitForFunction(() => window.read.flat().includes("root-first") && window.read.flat().includes("fixed"))
  assert.equal(await page.evaluate(() => window.read.flat().includes("root-ship")), false)
  await page.locator('[data-message="ship"]').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.read.flat().includes("root-ship"))
  assert.deepEqual(await page.evaluate(() => window.read.flat().sort()), ["fixed", "root-first", "root-ship"])
}, 30_000)
