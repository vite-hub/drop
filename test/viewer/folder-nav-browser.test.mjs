import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { parseFrameMessage } from "../../shared/frame-messages.ts"
import { injectRuntime } from "../../shared/plan-runtime.ts"

// The real dock, folder nav, ⋯ menu and useFolderReview, with Nuxt's globals stubbed on window.
const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL("../../", import.meta.url))
const modules = new Map()
const candidates = []
let styles = readFileSync(require.resolve("tailwindcss/preflight.css"), "utf8")
styles += readFileSync(root + "node_modules/@vite-hub/ui/dist/styles.css", "utf8")
for (const name of ["ViewerReviewDock", "ViewerFolderNav", "ViewerMoreMenu"]) {
  const { descriptor } = parse(readFileSync(`${root}app/components/viewer/${name}.vue`, "utf8"))
  const id = `data-v-${name}`
  let code = transpileModule(compileScript(descriptor, { id, inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText
  if (descriptor.styles.length) {
    styles += compileStyle({ source: descriptor.styles[0].content, id, scoped: true }).code
    code =
      code.replace("export default", "const component =") + `\ncomponent.__scopeId = "${id}"; export default component`
  }
  modules.set(name, code)
  for (const match of descriptor.scriptSetup.content.matchAll(/"([^"]*)"/g)) candidates.push(...match[1].split(/\s+/))
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
}
modules.set(
  "useFolderReview",
  transpileModule(readFileSync(`${root}app/composables/useFolderReview.ts`, "utf8"), {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText.replace("#shared/links", `${root}shared/links.ts`),
)
const utilities = await compile(
  "@theme { --spacing: .25rem; --breakpoint-sm: 40rem; --color-success: var(--ui-success); } @tailwind utilities;",
)
styles += utilities.build([...candidates, "fixed", "z-[60]"])
styles +=
  ":root { --ui-success: rgb(22 163 74); --ui-bg-inverted: rgb(255 255 255); --ui-text-inverted: rgb(10 10 10); }"

const entry = `
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  import Dock from "ViewerReviewDock"
  import FolderNav from "ViewerFolderNav"
  import More from "ViewerMoreMenu"
  import { useFolderReview } from "useFolderReview"
  import { keys } from "${root}app/utils/keys.ts"
  import { prefetchedDropKey } from "${root}app/utils/prefetched.ts"
  import { useViewerPopoverReturn } from "${root}app/composables/useViewerPopoverReturn.ts"
  Object.assign(window, Vue, VueUse)
  Object.assign(window, { keys, prefetchedDropKey, prefetch: () => {} })
  window.useViewerPopoverReturn = useViewerPopoverReturn
  window.useHead = () => {}
  const states = new Map()
  window.useState = (key, init) => {
    if (!states.has(key)) states.set(key, Vue.ref(init()))
    return states.get(key)
  }
  window.requests = []
  window.failures = []
  window.useNotify = () => ({ fail: (title) => window.failures.push(title) })
  window.$fetch = async (url, options) => {
    window.requests.push(options.method + " " + url)
    if (window.holdApproval) await new Promise((release) => (window.releaseApproval = release))
    if (window.failApproval) throw new Error("Offline")
    return { approval: null }
  }
  const params = new URL(location.href).searchParams
  const items = ["Plan", "Pull request", "Notes", "Second pull request"].map((title, index) => ({
    id: "d" + index,
    link: "l" + index,
    slug: "s" + index,
    title,
    kind: "markdown",
    approved: index === 3,
    pr: index % 2 === 1,
    ...(index === 2 && params.has("linked") ? { linked: true } : {}),
  }))
  const detail = (at) => ({
    id: items[at].id,
    canComment: true,
    folderReview: params.has("outside")
      ? undefined
      : { folder: { id: "f", link: "f", slug: "reviews", title: "Reviews" }, at, items },
  })
  const drop = Vue.ref(detail(Number(params.get("at") ?? 0)))
  window.navigateTo = (to) => {
    window.wentTo = to
    const index = items.findIndex((item) => "/drops/" + item.id === to.split("?")[0])
    const go = () => (drop.value = detail(index))
    if (window.holdNavigation) window.arrive = go
    else go()
  }
  const app = Vue.createApp({
    setup() {
      const folder = useFolderReview(drop, { publicView: false, available: () => true, canApprove: () => !params.has("visitor"), approvalNotices: Vue.ref(0) })
      const moreOpen = Vue.ref(false)
      const shareOpen = Vue.ref(false)
      window.addEventListener("keydown", (event) => folder.press(event.key.toLowerCase(), false) && event.preventDefault())
      return () => [
        Vue.h(Dock, { open: false, heading: "none", overlay: true }, {
          toolbar: () => [
            folder.shown.value
              ? Vue.h(FolderNav, {
                  folder: drop.value.folderReview.folder.title,
                  items: folder.items.value,
                  at: folder.at.value,
                  canApprove: folder.canApprove.value,
                  to: folder.to,
                  open: folder.listOpen.value,
                  "onUpdate:open": (value) => (folder.listOpen.value = value),
                  onShow: folder.show,
                  onStep: folder.step,
                  onApprove: folder.toggleApproval,
                })
              : null,
            Vue.h("button", null, "Comments"),
            Vue.h(More, {
              open: moreOpen.value,
              "onUpdate:open": (value) => (moreOpen.value = value),
              pop: false,
              details: false,
              history: false,
              items: [[{ label: "Share…", onSelect: () => (shareOpen.value = true) }]],
            }),
          ],
        }),
        Vue.h("output", { id: "at" }, drop.value.id),
        shareOpen.value ? Vue.h("output", { id: "share" }, "Sharing") : null,
      ]
    },
  })
  const passthrough = { setup: (_, { slots }) => () => slots.default?.() }
  app.component("UTooltip", passthrough)
  app.component("UPopover", {
    props: { open: Boolean },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => () => [
      Vue.h("span", { style: "display: contents", onClick: () => emit("update:open", !props.open) }, slots.default?.()),
      props.open ? Vue.h("div", { "data-popover": "" }, slots.content?.()) : null,
    ],
  })
  app.component("UDropdownMenu", {
    props: { open: Boolean, items: Array },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => () => [
      Vue.h("span", { style: "display: contents", onClick: () => emit("update:open", !props.open) }, slots.default?.()),
      props.open
        ? Vue.h(Vue.Teleport, { to: "body" }, Vue.h("div", { role: "menu" }, props.items.flat().map((item) =>
            Vue.h("button", { role: "menuitem", onClick: (event) => (item.onSelect(event), emit("update:open", false)) }, item.label))))
        : null,
    ],
  })
  app.component("UIcon", { render: () => Vue.h("span", { class: "iconify" }) })
  app.component("NuxtLink", {
    props: { to: String },
    setup: (props, { attrs, slots }) => () => Vue.h("a", { ...attrs, href: props.to }, slots.default?.()),
  })
  app.mount("#app")
`
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    {
      name: "folder-nav-fixture",
      resolveId: (id) => (id.endsWith("fixture") ? "\0fixture" : modules.has(id) ? "\0" + id : undefined),
      load: (id) => (id === "\0fixture" ? entry : modules.get(id.slice(1))),
    },
  ],
  build: { write: false, lib: { entry: "\0fixture", formats: ["es"] } },
})
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(
  (item) => item.type === "chunk" && item.isEntry,
).code
const frameHtml = injectRuntime(`<!doctype html><p tabindex="0" id="body">A framed doc</p>`, false, 0, true)

async function open(page, query = "") {
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>${styles}</style><div id="app"></div><script type="module" src="/fixture.js"></script>`,
    })
  })
  await page.goto(`https://drop.test/${query}`)
}

test("J and K step through the folder's items, [ opens the list, and the arrows stop at the ends", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page)
    const nav = page.getByRole("group", { name: "Folder review" })
    const count = nav.getByRole("button", { name: /^Reviews, / })
    await count.waitFor()
    assert.equal((await count.innerText()).replace(/\s+/g, " ").trim(), "1 / 4")
    assert.equal(await nav.getByRole("button", { name: "Previous", exact: true }).isDisabled(), true)

    await page.keyboard.press("j")
    await page.locator("#at", { hasText: "d1" }).waitFor()
    assert.equal((await count.innerText()).replace(/\s+/g, " ").trim(), "2 / 4")
    await page.keyboard.press("k")
    await page.locator("#at", { hasText: "d0" }).waitFor()
    await nav.getByRole("button", { name: "Next", exact: true }).click()
    await page.locator("#at", { hasText: "d1" }).waitFor()

    await page.keyboard.press("[")
    const list = page.getByRole("navigation", { name: "Items in Reviews" })
    await list.waitFor()
    assert.deepEqual(
      await list.getByRole("link").evaluateAll((links) =>
        links.map((link) => [
          [...link.children]
            .map((part) => part.textContent.trim())
            .join(" ")
            .trim(),
          link.getAttribute("aria-current"),
        ]),
      ),
      [
        ["1 Plan", null],
        ["2 Pull request", "page"],
        ["3 Notes", null],
        ["4 Second pull request", null],
      ],
    )
    assert.equal(
      await list
        .getByRole("link", { name: /Second pull request/ })
        .getByLabel("Approved")
        .count(),
      1,
    )
    await list.getByRole("link", { name: /Second pull request/ }).click()
    await page.locator("#at", { hasText: "d3" }).waitFor()
    await list.waitFor({ state: "detached" })
    assert.equal(await nav.getByRole("button", { name: "Next", exact: true }).isDisabled(), true)
    await page.keyboard.press("j")
    assert.equal(await page.locator("#at").textContent(), "d3")
  } finally {
    await browser.close()
  }
}, 30_000)

test("A approves a pull request's drop and turns its check green, and a failed save rolls it back", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page, "?at=1")
    const nav = page.getByRole("group", { name: "Folder review" })
    const approve = nav.getByRole("button", { name: "Approve", exact: true })
    await approve.waitFor()
    const fill = (button) => button.evaluate((element) => getComputedStyle(element).backgroundColor)
    const unapproved = await fill(approve)

    await page.keyboard.press("a")
    const approved = nav.getByRole("button", { name: "Approved, undo", exact: true })
    await approved.waitFor()
    assert.equal(await approved.getAttribute("aria-pressed"), "true")
    const done = await fill(approved)
    assert.notEqual(done, unapproved)
    const [red, greenness, blue] = done.match(/[\d.]+/g).map(Number)
    assert.ok(greenness > red && greenness > blue, `the approved check is green: ${done}`)
    assert.deepEqual(await page.evaluate(() => window.requests), ["PUT /api/drops/d1/approval"])

    await page.evaluate(() => (window.failApproval = true))
    await approved.click()
    await approved.waitFor()
    assert.deepEqual(await page.evaluate(() => window.failures), ["Couldn't undo the approval"])

    await page.keyboard.press("j")
    await page.locator("#at", { hasText: "d2" }).waitFor()
    assert.equal(await nav.getByRole("button", { name: /^Approve/ }).count(), 0, "no Approve on an item with no PR")
  } finally {
    await browser.close()
  }
}, 30_000)

test("A while the next item is still loading approves nothing, and then approves the item that's shown", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page)
    const nav = page.getByRole("group", { name: "Folder review" })
    await nav.getByRole("button", { name: /^Reviews, / }).waitFor()
    await page.evaluate(() => (window.holdNavigation = true))
    await page.keyboard.press("j")
    await page.keyboard.press("a")
    assert.equal(await nav.getByRole("button", { name: "Approve", exact: true }).count(), 0)
    assert.deepEqual(await page.evaluate(() => window.requests), [])
    await page.evaluate(() => window.arrive())
    await page.locator("#at", { hasText: "d1" }).waitFor()
    await page.keyboard.press("a")
    assert.deepEqual(await page.evaluate(() => window.requests), ["PUT /api/drops/d1/approval"])
  } finally {
    await browser.close()
  }
}, 30_000)

test("visitors see an approved check they can't press, and nothing on an unapproved pull request", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page, "?visitor&at=3")
    const nav = page.getByRole("group", { name: "Folder review" })
    await nav.getByRole("img", { name: "Approved" }).waitFor()
    assert.equal(await nav.getByRole("button", { name: /Approve/ }).count(), 0)
    await page.keyboard.press("a")
    assert.deepEqual(await page.evaluate(() => window.requests), [])
    await page.keyboard.press("k")
    await page.keyboard.press("k")
    await page.locator("#at", { hasText: "d1" }).waitFor()
    assert.equal(await nav.getByRole("img", { name: "Approved" }).count(), 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("outside a folder the pill has no folder group, and a menu row that opens a dialog closes the menu", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page, "?outside")
    await page.getByRole("button", { name: "Comments", exact: true }).waitFor()
    assert.equal(await page.getByRole("group", { name: "Folder review" }).count(), 0)
    assert.deepEqual(
      await page
        .getByRole("group", { name: "Document tools" })
        .getByRole("button")
        .evaluateAll((buttons) => buttons.map((button) => button.ariaLabel ?? button.textContent)),
      ["Comments", "More"],
    )
    await page.keyboard.press("j")
    assert.equal(await page.locator("#at").textContent(), "d0")
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitem", { name: "Share…", exact: true }).click()
    await page.locator("#share").waitFor()
    assert.equal(await page.getByRole("menu").count(), 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("a framed doc hands J, K, L and [ to the viewer", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.route("**/*", (route) =>
      route.fulfill(
        new URL(route.request().url()).pathname === "/frame"
          ? { contentType: "text/html; charset=utf-8", body: frameHtml }
          : {
              contentType: "text/html",
              body: `<script>window.posts = []; addEventListener("message", (event) => event.data?.__drop && window.posts.push(event.data))</script><iframe src="/frame"></iframe>`,
            },
      ),
    )
    await page.goto("https://drop.test/")
    await page.waitForFunction(() => window.posts.some((message) => message.type === "ready"))
    await page.frameLocator("iframe").locator("#body").focus()
    for (const key of ["j", "k", "l", "["]) await page.keyboard.press(key)
    await page.waitForFunction(() => window.posts.filter((message) => message.type === "key").length >= 4)
    const keys = (await page.evaluate(() => window.posts)).filter((message) => message.type === "key")
    assert.deepEqual(
      keys.map((message) => message.key),
      ["j", "k", "l", "["],
    )
    for (const message of keys) assert.ok(parseFrameMessage(message), `${message.key} is a valid frame message`)
  } finally {
    await browser.close()
  }
}, 30_000)

test("an item linked from another folder is marked in the list and opens through this folder", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page, "?linked&at=1")
    await page.getByRole("group", { name: "Folder review" }).waitFor()
    await page.keyboard.press("[")
    const list = page.getByRole("navigation", { name: "Items in Reviews" })
    await list.waitFor()
    assert.deepEqual(
      await list
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => [
            link.getAttribute("href"),
            link.querySelector("[data-linked]")?.getAttribute("aria-label"),
          ]),
        ),
      [
        ["/drops/d0", undefined],
        ["/drops/d1", undefined],
        ["/drops/d2?in=f", "Linked from another folder"],
        ["/drops/d3", undefined],
      ],
    )
    await page.keyboard.press("Escape")
    await page.keyboard.press("j")
    await page.locator("#at", { hasText: "d2" }).waitFor()
    assert.equal(await page.evaluate(() => window.wentTo), "/drops/d2?in=f")
  } finally {
    await browser.close()
  }
})

test("J while an approval is saving leaves the item only once the save lands", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await open(page, "?at=1")
    await page.getByRole("group", { name: "Folder review" }).waitFor()
    await page.evaluate(() => (window.holdApproval = true))
    await page.keyboard.press("a")
    await page.keyboard.press("j")
    assert.equal(await page.evaluate(() => window.wentTo), undefined)
    await page.evaluate(() => window.releaseApproval())
    await page.locator("#at", { hasText: "d2" }).waitFor()
  } finally {
    await browser.close()
  }
}, 30_000)
