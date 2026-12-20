import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { useIntervalFn } from "@vueuse/core"
import {
  activeMessageSession,
  agentStatusLine,
  answerStatusLine,
  isFinalStatus,
  isFailing,
  isPendingStart,
  shortSession,
} from "../../app/utils/agent-status.ts"
import * as comments from "vite-hub/comments/client"
import * as ui from "vite-hub/ui"
import * as headless from "vite-hub/ui/headless"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"
import * as feedback from "../../shared/feedback.ts"
import * as linkEmbed from "../../shared/link-embed.ts"
import * as schemas from "../../shared/schemas.ts"
import * as agents from "../../shared/agents.ts"
import { needsLook, toMessage, toThread } from "../../app/utils/comment-threads.ts"
import { COMMENT_ICON, timeAgo } from "../../app/utils/format.ts"

const read = (path) => readFileSync(new URL(`../../app/${path}`, import.meta.url), "utf8")
const modules = {
  vue,
  "vite-hub/ui": ui,
  "vite-hub/ui/headless": headless,
  "vite-hub/comments/client": comments,
  "#shared/agents": agents,
  "#shared/feedback": feedback,
  "#shared/link-embed": linkEmbed,
  "#shared/schemas": schemas,
}
function load(code, bindings, { server = false } = {}) {
  const { outputText } = transpileModule(
    code.replaceAll("import.meta.server", String(server)).replaceAll("import.meta.client", String(!server)),
    { compilerOptions: { module: ModuleKind.CommonJS } },
  )
  const exports = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    (id) => modules[id],
    exports,
    ...Object.values(bindings),
  )
  return exports
}
const compile = (path) =>
  compileScript(parse(read(path)).descriptor, { id: path, inlineTemplate: true, templateOptions: { ssr: false } })
    .content

const COMMENT = {
  id: "comment-1",
  messageId: "message-1",
  n: 1,
  kind: "page",
  body: "Make this bigger.",
  quote: null,
  suggestion: null,
  fields: null,
  version: 1,
  resolved: false,
  agent: null,
  mine: true,
  authorId: "maxi",
  authorName: "Maxi",
  authorImage: null,
  mentions: [],
  attachments: [],
  replies: [],
  people: [],
  createdAt: 1,
  editedAt: null,
}

// The server sends `isOwner` to everyone who may manage the drop, which every admin may, and `mine` to its owner.
const READERS = {
  "admin owner": { me: { id: "maxi", role: "admin" }, isOwner: true, mine: true },
  "member who owns it": { me: { id: "maxi", role: "member" }, isOwner: true, mine: true },
  "admin who does not own it": { me: { id: "ana", role: "admin" }, isOwner: true },
  guest: { me: null, isOwner: false },
}

async function render(path, props, { me, ...access }, extra = {}, components = {}) {
  const drop = {
    id: "drop",
    kind: "html",
    ...access,
    trashedAt: null,
    versions: [],
    ancestors: [],
    siteScreenshot: null,
  }
  const { computed, onMounted, ref, useTemplateRef, watch } = vue
  const auto = {
    computed,
    onMounted,
    ref,
    useTemplateRef,
    watch,
    needsLook,
    COMMENT_ICON,
    injectDrop: () => ({ drop: { data: vue.ref(drop) } }),
    useMe: () => ({ data: vue.ref(me) }),
    usePasteSend: () => () => {},
    useRuntimeConfig: () => ({ public: { everyplaceOrigin: "https://everyplace.test" } }),
    useEventListener: () => {},
    useConfirm: () => async () => false,
    useVersionTo: () => () => "",
    injectDropComments: () => ({
      user: vue.ref(undefined),
      people: vue.ref([]),
      attachmentUrl: () => undefined,
      can: () => false,
      users: async () => [],
      thread: (comment) => toThread(comment, { kind: "drop", id: "drop" }),
    }),
    ...extra,
  }
  const { useAgentOwner } = load(read("composables/useAgentOwner.ts"), auto, { server: true })
  const app = vue.createSSRApp(load(compile(path), { ...auto, useAgentOwner }, { server: true }).default, props)
  app.component("UiTabs", (attrs) => vue.h("div", attrs.items.map((item) => item.label).join(" ")))
  app.component("UiDropdownMenu", (attrs) =>
    vue.h(
      "ul",
      attrs.items.flat().map((item) => vue.h("li", item.label)),
    ),
  )
  for (const name of ["UiButton", "UiTooltip", "Icon", "AgentDetails"]) app.component(name, () => null)
  for (const [name, component] of Object.entries(components)) app.component(name, component)
  return renderToString(app)
}

for (const [name, reader] of Object.entries(READERS)) {
  const allowed = name === "admin owner"

  test(`${name} ${allowed ? "sees" : "does not see"} the Agent tab`, async () => {
    const html = await render("components/viewer/ViewerPanelTabs.vue", { tab: "comments", comments: 2 }, reader)
    assert.equal(/Agent/.test(html), allowed)
  })

  test(`${name} ${allowed ? "can" : "cannot"} send a comment to the agent`, async () => {
    const html = await render("components/viewer/ViewerCommentThread.vue", { comment: COMMENT }, reader)
    assert.match(html, /<li>Copy prompt<\/li>/)
    assert.equal(/<li>Send to agent<\/li>/.test(html), allowed)
  })
}

test("a folder has no comments, so its panel holds only the agent", async () => {
  const html = await render("components/viewer/ViewerPanelTabs.vue", { tab: "agent" }, READERS["admin owner"])
  assert.match(html, /Agent/)
  assert.doesNotMatch(html, /Comments/)
})

test("the live view frames Everyplace with the local network features delegated", async () => {
  const html = await render("components/viewer/ViewerAgentLive.vue", { session: "a b/c" }, READERS["admin owner"])
  const frame = html.match(/<iframe[^>]*>/)[0]
  assert.match(frame, / src="https:\/\/everyplace\.test\/link\/embed\?session=a%20b%2Fc"/)
  assert.match(frame, / allow="local-network-access; local-network; loopback-network"/)
  assert.match(frame, / title="Live view of the session"/)
  assert.match(frame, / referrerpolicy="origin"/)
})

const withoutRealtime = { useRuntimeConfig: () => ({ public: { realtime: false } }), useThrottleFn: (run) => run }

test("the visible Agent tab refreshes empty and replied conversations until hidden", async () => {
  const shown = vue.ref(true)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ statuses: {}, machine: { online: false }, start: { last: null } })
    .mockResolvedValueOnce({ statuses: { m: { status: "replied" } }, machine: { online: true }, start: { last: null } })
    .mockResolvedValue({ thread: ["reply", "follow-up"], statuses: {}, start: { last: null } })
  const { useAgentConversation } = load(read("composables/useAgentConversation.ts"), {
    computed: vue.computed,
    ref: vue.ref,
    shallowRef: vue.shallowRef,
    toValue: vue.toValue,
    watch: vue.watch,
    useDocumentVisibility: () => vue.ref("visible"),
    useIntervalFn,
    isFinalStatus,
    isPendingStart,
    ...withoutRealtime,
    $fetch: fetch,
  })
  const scope = vue.effectScope()
  vi.useFakeTimers()
  try {
    const { conversation } = scope.run(() => useAgentConversation("drop", () => shown.value))
    await vi.advanceTimersByTimeAsync(30_000)
    assert.equal(conversation.value.machine.online, true)
    await vi.advanceTimersByTimeAsync(30_000)
    assert.equal(conversation.value.thread.at(-1), "follow-up")
    shown.value = false
    await vue.nextTick()
    await vi.advanceTimersByTimeAsync(30_000)
    assert.equal(fetch.mock.calls.length, 3)
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

// vueuse restarts its timer when the interval changes only where `window` exists.
function followingInterval(callback, interval) {
  let timer
  const resume = () => {
    clearInterval(timer)
    timer = setInterval(callback, vue.toValue(interval))
  }
  vue.watch(interval, () => timer && resume())
  return { resume, pause: () => clearInterval(timer) }
}

test("after a delivered start the panel keeps refreshing, and follows the new session, until it replies", async () => {
  const startedAt = Date.now()
  const start = (status) => ({ last: { status, at: startedAt, session: "new-session" } })
  const reply = { id: "r", agent: { harness: "claude" }, createdAt: startedAt + 1000 }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ thread: [], statuses: {}, start: start("delivered") })
    .mockResolvedValueOnce({ thread: [], statuses: {}, start: start("delivered") })
    .mockResolvedValue({ thread: [reply], statuses: {}, start: start("delivered") })
  const { useAgentConversation } = load(read("composables/useAgentConversation.ts"), {
    computed: vue.computed,
    ref: vue.ref,
    shallowRef: vue.shallowRef,
    toValue: vue.toValue,
    watch: vue.watch,
    useDocumentVisibility: () => vue.ref("visible"),
    useIntervalFn: followingInterval,
    isFinalStatus,
    isPendingStart,
    ...withoutRealtime,
    $fetch: fetch,
  })
  const scope = vue.effectScope()
  vi.useFakeTimers({ now: startedAt })
  try {
    const { following } = scope.run(() => useAgentConversation("drop", () => true))
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(following.value, "new-session")
    await vi.advanceTimersByTimeAsync(5100)
    assert.equal(fetch.mock.calls.length, 2)
    assert.equal(following.value, "new-session")
    await vi.advanceTimersByTimeAsync(5100)
    assert.equal(following.value, null)
    await vi.advanceTimersByTimeAsync(10_000)
    assert.equal(fetch.mock.calls.length, 3)
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

const renderAgent = (thread, statuses, { answers = [], signIn = false } = {}) =>
  render(
    "components/viewer/ViewerAgent.vue",
    { drop: "drop", comments: [], shown: false },
    READERS["admin owner"],
    {
      nextTick: vue.nextTick,
      useNotify: () => ({ alert() {} }),
      useRelativeNow: () => vue.ref(0),
      useAgentConversation: () => ({
        conversation: vue.ref({
          thread,
          statuses,
          answers,
          machine: { online: !signIn, signIn },
          sessions: [],
          start: { last: null },
        }),
        following: vue.ref(null),
        problem: vue.ref(null),
      }),
      useAgentAction: () => ({ action: vue.ref(null), error: vue.ref(null), pressing: vue.ref(false) }),
      activeMessageSession,
      agentStatusLine,
      answerStatusLine,
      isFailing,
      isPendingStart,
      shortSession,
      timeAgo,
      toMessage,
    },
    { UiButton: (attrs) => vue.h("button", attrs.label) },
  )

test("a message with images that ended without a reply can be sent again", async () => {
  const message = {
    ...COMMENT,
    id: "m",
    attachments: [{ id: "a", filename: "shot.png", contentType: "image/png", size: 3, url: "/files/a" }],
  }
  const html = await renderAgent([message], { m: { status: "ended", at: 1 } })
  assert.match(html, /The session ended without replying/)
  assert.match(html, /<button[^>]*>Send again<\/button>/)
})

test("a queued message can be cancelled only while the computer still holds it", async () => {
  const html = await renderAgent(
    ["a", "b", "c", "d"].map((id) => ({ ...COMMENT, id, attachments: [] })),
    {
      a: { status: "sent", at: 1 },
      b: { status: "queued", via: "claude", at: 1 },
      c: { status: "queued", via: "t3", at: 1 },
      d: { status: "queued", at: 1 },
    },
  )
  assert.equal(html.match(/<button[^>]*>Cancel<\/button>/g)?.length, 2)
})

test("while Everyplace must sign in again, a sent message and a sent answer read as not delivered", async () => {
  const answer = { questionId: "color", question: "Which color?", status: "sent", at: 2, sentAt: 2 }
  const html = await renderAgent(
    [{ ...COMMENT, id: "m", attachments: [] }],
    { m: { status: "sent", at: 1 } },
    {
      answers: [answer],
      signIn: true,
    },
  )
  assert.match(html, /Reconnect Everyplace/)
  assert.equal(html.match(/Not delivered: reconnect Everyplace/g)?.length, 2)
  assert.match(html, /Your answer to “Which color\?”/)
  assert.ok(html.indexOf("Which color") > html.indexOf("<li"))
})

test("an answer's notice shows its status like a message", async () => {
  const answer = { questionId: "color", question: "Which color?", status: "working", at: 2, sentAt: 2 }
  const html = await renderAgent([], {}, { answers: [answer] })
  assert.match(html, /Your answer to “Which color\?”/)
  assert.match(html, /· Working/)
  assert.doesNotMatch(html, /No messages yet/)
  const read = await renderAgent([], {}, { answers: [{ ...answer, status: "ended" }] })
  assert.match(read, /Read by the session/)
  assert.doesNotMatch(read, /without replying|Send again/)
})
