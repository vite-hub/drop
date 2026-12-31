import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite-plus"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { ModuleKind, transpileModule } from "typescript"

// Mount the real PR-linked Comments panel, with ViteHub's CommentPanel, the real Drop and GitHub states, and GitHub
// mocked at the route the panel posts to. Vite serves it so "vite-hub/ui" and "#shared" resolve as in the app.
const app = (path) => fileURLToPath(new URL(`../../app/${path}`, import.meta.url))
const root = fileURLToPath(new URL("../../node_modules/.cache/github-comments-browser/", import.meta.url))
rmSync(root, { force: true, recursive: true })
mkdirSync(root, { recursive: true })
const panelSource = readFileSync(app("components/viewer/ViewerComments.vue"), "utf8")
writeFileSync(
  `${root}panel.js`,
  transpileModule(compileScript(parse(panelSource).descriptor, { id: "github-panel", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText,
)
writeFileSync(`${root}index.html`, '<div id="app"></div><script type="module" src="/main.js"></script>')
writeFileSync(
  `${root}main.js`,
  `import * as Vue from "vue"
  import { createInjectionState } from "@vueuse/core"
  import { createCommentsClient } from "vite-hub/comments/client"
  import { createMemoryTransport } from "vite-hub/comments/testing"
  import { useComments } from "vite-hub/ui/headless"
  import Panel from "./panel.js"
  import { mergeComments } from "${app("utils/merge-comments.ts")}"
  Object.assign(window, Vue, { createInjectionState, mergeComments })
  const { provideGitHubComments, injectGitHubComments } = await import("${app("composables/useGitHubComments.ts")}")
  window.injectGitHubComments = injectGitHubComments
  const subject = { kind: "drop", id: "doc" }
  const me = { id: "me", name: "Me" }
  const github = (id, extra) => ({
    source: "github", id, kind: "text", body: "Rename this", createdAt: 2, resolved: false, path: "src/app.ts", line: 14,
    replies: [], authorId: "github:8", authorName: "hubot", authorImage: null, ...extra,
  })
  window.githubComments = [
    github("github:PRRT_1", { replies: [{ id: "github:101", body: "Done in the next push", authorId: "github:7", authorName: "mona", authorImage: null, createdAt: 3 }] }),
    github("github:200", { kind: "page", body: "Looks close overall", path: undefined, line: undefined }),
  ]
  const dropThread = { id: "d1", scope: "drop:doc", n: 1, subject, anchor: { kind: "page" }, status: "open", author: me,
    messages: [{ id: "m1", threadId: "d1", body: "Tighten the intro", author: me, mentions: [], attachments: [], createdAt: 1 }], createdAt: 1, updatedAt: 1 }
  const transport = createMemoryTransport({ user: me, threads: [dropThread] })
  const client = createCommentsClient({ transport, user: me })
  await client.refresh()
  const user = Vue.computed(() => me)
  const comments = useComments({ client, subject: Vue.computed(() => subject), user, can: () => true, hotkey: false })
  window.useMe = () => ({ data: Vue.ref(me) })
  window.pull = Vue.shallowRef({ comments: window.githubComments })
  window.useApi = () => ({ data: window.pull, execute: async () => {} })
  window.keys = { pullComments: (id) => "pull-comments:" + id }
  window.$fetch = async (url, options) => {
    const response = await fetch(url, { method: options.method, headers: { "content-type": "application/json" }, body: JSON.stringify(options.body) })
    return response.json()
  }
  window.injectDropComments = () => ({ comments, user, people: Vue.ref([]), can: () => true, upload: async () => [], attachmentUrl: (key) => ({ url: key }) })
  window.injectSiteCommentFields = () => undefined
  window.useCommentsRecovery = () => ({ open: Vue.ref(false) })
  window.located = []
  window.dropRows = Vue.shallowRef([{ id: "d1", attachments: [] }])
  window.dropThreads = comments.threads
  const view = Vue.createApp({
    setup() {
      window.github = provideGitHubComments({ dropId: () => "doc", linked: () => true, preview: () => undefined, subject: () => subject })
      const status = Vue.ref("open")
      return () => Vue.h("div", { style: "width:360px;height:640px;display:flex" }, Vue.h(Panel, {
        status: status.value, "onUpdate:status": (value) => (status.value = value),
        comments: window.dropRows.value, canComment: true, outdated: new Set(), unsent: new Map(), recoveryCount: 0, unlistedHere: false,
        onFocus: (comment) => window.located.push("focus:" + comment.id), onLocate: (comment) => window.located.push("locate:" + comment.id),
      }))
    },
  })
  view.component("Icon", { render: () => Vue.h("span") })
  view.mount("#app")`,
)

async function open(browser) {
  const server = await createServer({
    configFile: false,
    root,
    logLevel: "warn",
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: { "#shared": fileURLToPath(new URL("../../shared", import.meta.url)) },
      dedupe: ["vue"],
    },
    server: { host: "127.0.0.1", port: 0, fs: { strict: false } },
  })
  await server.listen()
  const page = await browser.newPage()
  page.on("close", () => void server.close())
  const posts = []
  await page.route("**/api/drops/doc/github-thread", async (route) => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({ json: { id: "github:900" } })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('button[data-thread-id="d1"]').waitFor()
  return { page, posts }
}

const rows = (page) =>
  page.locator("button[data-thread-id]").evaluateAll((items) => items.map((item) => item.dataset.threadId))

test("source chips filter Drop and GitHub threads across a refresh", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  const { page } = await open(browser)
  assert.deepEqual(await rows(page), ["d1", "github:PRRT_1", "github:200"])
  await page.locator("[data-part=comment-panel-source]", { hasText: "GitHub" }).click()
  assert.deepEqual(await rows(page), ["d1"])
  await page.locator("[data-part=comment-panel-source]", { hasText: "GitHub" }).click()
  await page.locator("[data-part=comment-panel-source]", { hasText: "Drop" }).click()
  assert.deepEqual(await rows(page), ["github:PRRT_1", "github:200"])
  assert.ok(
    await page.evaluate(() => window.github.comments.value[0].replies[0] === window.githubComments[0].replies[0]),
  )
  await page.evaluate(() => {
    window.pull.value = { comments: [window.githubComments[1]] }
  })
  assert.deepEqual(await rows(page), ["github:200"])
})

test("a GitHub thread opens in its row, and Reply and Resolve call the route", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, posts } = await open(browser)
  await page.locator('button[data-thread-id="github:PRRT_1"]').click()
  await page.getByText("Done in the next push").waitFor()
  assert.deepEqual(await page.evaluate(() => window.located), [])
  const thread = page.locator("[data-slot=comment-thread]")
  await thread.getByRole("textbox").fill("Thanks, checking")
  await thread.getByRole("button", { name: "Reply", exact: true }).click()
  await page.getByText("Thanks, checking").waitFor()
  assert.deepEqual(posts, [{ change: { action: "reply", body: "Thanks, checking", thread: "PRRT_1" } }])
  await thread.getByRole("button", { name: "Resolve", exact: true }).click()
  await page.waitForFunction(() => document.body.textContent.includes("Resolved"))
  assert.deepEqual(posts.at(-1), { change: { action: "resolve", thread: "PRRT_1" } })
})

test("a Drop thread still moves to its pin while it opens in the row", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, posts } = await open(browser)
  await page.locator('button[data-thread-id="d1"]').click()
  assert.deepEqual(await page.evaluate(() => window.located), ["locate:d1"])
  await page.getByText("Tighten the intro").first().waitFor()
  assert.deepEqual(posts, [])
})

test("refreshing screenshot previews keeps the first match and scales linearly", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  const { page } = await open(browser)
  const [small, large] = await page.evaluate(async () => {
    const first = window.dropThreads.value[0]
    const refresh = async (length, url) => {
      const threads = Array.from({ length }, (_, n) => ({ ...first, id: "d" + n, n }))
      window.dropThreads.value = threads
      let count = 0
      window.dropRows.value = threads.map(({ id }, index) => ({
        get id() {
          count++
          return id
        },
        attachments: index === 0 ? [{ filename: "screenshot.png", contentType: "image/png", url }] : [],
      }))
      window.dropRows.value.push({ id: "d0", attachments: [] })
      await window.nextTick()
      return count
    }
    return [await refresh(16, "/old.png"), await refresh(64, "/new.png")]
  })
  const previews = page.locator('[data-thread-id="d0"] img[data-review-thumb]')
  assert.deepEqual(await previews.evaluateAll((images) => images.map((image) => image.getAttribute("src"))), [
    "/new.png",
  ])
  assert.ok(large <= small * 6, `quadrupling the rows grew id reads from ${small} to ${large}`)
})

test("plain rows skip the preview index until a screenshot arrives", { timeout: 60_000 }, async () => {
  await using browser = await chromium.launch()
  const { page } = await open(browser)
  const row = page.locator('button[data-thread-id="d1"]')
  const reads = await page.evaluate(async () => {
    window.pull.value = { comments: [] }
    await window.nextTick()
    let count = 0
    const comment = { attachments: [] }
    Object.defineProperty(comment, "id", { get: () => (count++, "d1") })
    window.dropRows.value = [comment]
    await window.nextTick()
    return count
  })
  assert.equal(reads, 0)
  assert.match(await row.textContent(), /Tighten the intro/)
  await page.evaluate(() => {
    window.dropRows.value = [
      { id: "d1", attachments: [{ filename: "screenshot.png", contentType: "image/png", url: "/shot.png" }] },
    ]
  })
  assert.equal(await row.locator("img[data-review-thumb]").count(), 1)
  await page.evaluate(() => {
    window.dropRows.value = [{ id: "d1", attachments: [] }]
  })
  assert.equal(await row.locator("img[data-review-thumb]").count(), 0)
  await row.click()
  assert.deepEqual(await page.evaluate(() => window.located), ["locate:d1"])
})
