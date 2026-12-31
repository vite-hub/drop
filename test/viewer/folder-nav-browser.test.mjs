import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { expect, test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { parseFrameMessage } from "../../shared/frame-messages.ts"
import { injectRuntime } from "../../shared/plan-runtime.ts"
import { dockStyles } from "./dock-styles.mjs"

// The real dock, folder nav and its rows, ⋯ menu and useFolderReview, with Nuxt's globals stubbed on window.
const root = fileURLToPath(new URL("../../", import.meta.url))
const modules = new Map()
const candidates = []
let styles = dockStyles
for (const name of [
  "ViewerReviewDock",
  "ViewerTabs",
  "ViewerFolderNav",
  "ViewerFolderCanvas",
  "ViewerFolderCells",
  "ViewerMoreMenu",
]) {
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
  modules.set(name, code.replace("#shared/links", `${root}shared/links.ts`))
  for (const match of descriptor.scriptSetup.content.matchAll(/"([^"]*)"/g)) candidates.push(...match[1].split(/\s+/))
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
  for (const match of descriptor.template.content.matchAll(/:ui="\{\s*content: '([^']*)'/g))
    candidates.push(...match[1].split(/\s+/))
}
modules.set(
  "vite-hub/ui",
  `
  export { PagePill } from "${root}node_modules/@vite-hub/ui/dist/parts/components/page-pill.js"
  export const RelativeTime = { render: () => null }
`,
)
modules.set("../lib/frame-runtime", "export const loadHtmlRuntime = async () => {}")
modules.set(
  "useFolderReview",
  transpileModule(readFileSync(`${root}app/composables/useFolderReview.ts`, "utf8"), {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText.replace("#shared/links", `${root}shared/links.ts`),
)
const folderUtilities = readFileSync(`${root}app/assets/css/main.css`, "utf8").match(
  /^@utility folder-[\w-]+ \{[\s\S]*?^\}/gm,
)
const utilities = await compile(`
  @theme { --spacing: .25rem; --breakpoint-sm: 40rem; --color-success: var(--ui-success); }
  ${folderUtilities.join("\n")}
  @layer utilities { @tailwind utilities; }
`)
styles += utilities.build([...candidates, "fixed", "z-[60]"])
styles +=
  ":root { --ui-success: rgb(22 163 74); --ui-bg-inverted: rgb(255 255 255); --ui-text-inverted: rgb(10 10 10); }"

const entry = `
  import { pickerKey } from "${root}app/utils/picker-key.ts"
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from "reka-ui"
  import { createMemoryHistory, createRouter } from "vue-router"
  import Dock from "ViewerReviewDock"
  import ViewerTabs from "ViewerTabs"
  import FolderNav from "ViewerFolderNav"
  import Canvas from "ViewerFolderCanvas"
  import FolderCells from "ViewerFolderCells"
  import { KIND_ICONS, KIND_LABELS } from "${root}app/utils/format.ts"
  import More from "ViewerMoreMenu"
  import { useFolderReview } from "useFolderReview"
  import { keys } from "${root}app/utils/keys.ts"
  import { holdPrefetched, prefetchedDropKey, prefetchedSession, readKept } from "${root}app/utils/prefetched.ts"
  import { useKeyboardOpen } from "${root}app/composables/useKeyboardOpen.ts"
  import { useViewerPopoverReturn } from "${root}app/composables/useViewerPopoverReturn.ts"
  Object.assign(window, Vue, VueUse, { useKeyboardOpen })
  Object.assign(window, {
    keys,
    prefetchedDropKey,
    prefetchedSession,
    readKept,
    imagePaths: () => [],
    holdPrefetched,
    prefetch: async () => {},
    useNuxtApp: () => ({ _asyncData: {} }),
    KIND_ICONS,
    KIND_LABELS,
  })
  window.useViewerPopoverReturn = useViewerPopoverReturn
  window.useHead = () => {}
  const states = new Map()
  window.useState = (key, init) => {
    if (!states.has(key)) states.set(key, Vue.ref(init()))
    return states.get(key)
  }
  window.requests = []
  window.failures = []
  window.copies = []
  window.useCopy = () => ({ copy: (text, { announce }) => window.copies.push([announce, text]) })
  window.useRequestURL = () => new URL(location.href)
  window.useNotify = () => ({ fail: (title) => window.failures.push(title) })
  window.$fetch = async (url, options) => {
    window.requests.push(options.method + " " + url)
    return { approval: null }
  }
  const params = new URL(location.href).searchParams
  const titles = params.has("long")
    ? Array.from({ length: 30 }, (_, index) => "Item " + (index + 1))
    : ["Plan", "Pull request", params.has("markup") ? "[Draft]\\n\\n__init__.py" : "Notes", "Second pull request"]
  const items = titles.map((title, index) => ({
    id: "d" + index,
    link: "l" + index,
    slug: "s" + index,
    title,
    kind: "markdown",
    updatedAt: 0,
    approved: index === 3,
    pr: index % 2 === 1,
    ...(index === 2 && params.has("linked") ? { linked: true, where: { id: "elsewhere", title: "Elsewhere" } } : {}),
  }))
  const detail = (at) => ({
    id: items[at].id,
    canComment: true,
    folderReview: params.has("outside")
      ? undefined
      : { folder: { id: "f", link: "f", slug: "reviews", title: "Reviews" }, at, items },
  })
  const drop = Vue.ref(detail(Number(params.get("at") ?? 0)))
  window.review = drop
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/drops/:id", component: {} }] })
  await router.push("/drops/" + drop.value.id)
  window.useRouter = () => router
  window.gone = []
  router.afterEach((to, _, failure) => {
    if (failure) return
    window.wentTo = to.fullPath
    window.gone.push(to.fullPath)
    drop.value = detail(items.findIndex((item) => item.id === to.params.id))
  })
  const app = Vue.createApp({
    setup() {
      const folder = useFolderReview(drop, { publicView: params.has("public"), available: () => true })
      const moreOpen = Vue.ref(false)
      const shareOpen = Vue.ref(false)
      window.addEventListener("keydown", (event) => folder.press(event.key.toLowerCase(), false) && event.preventDefault())
      const counter = params.has("counter")
      const nav = () =>
        Vue.h(FolderNav, {
          folder: drop.value.folderReview.folder.title,
          list: { to: folder.to(drop.value.folderReview.folder), folder: drop.value.folderReview.folder, items: folder.items.value, link: folder.to },
          items: folder.items.value,
          at: folder.at.value,
          to: folder.to,
          variant: counter ? "counter" : "dots",
          open: folder.listOpen.value,
          "onUpdate:open": (value) => (folder.listOpen.value = value),
          onShow: folder.show,
          onStep: folder.step,
        })
      // The Inbox's top row: the same nav over rows that keep loading, with a count that goes back to the list.
      const inboxAt = Vue.ref(Number(params.get("at") ?? 0))
      window.inbox = []
      const inboxNav = () =>
        Vue.h(FolderNav, {
          folder: "Inbox",
          items: items.slice(0, 3),
          at: inboxAt.value,
          to: (item) => "/inbox?item=" + item.id,
          more: !params.has("last"),
          listLabel: "Show the Inbox list",
          onList: () => window.inbox.push("list"),
          onShow: (index) => (inboxAt.value = index),
          onStep: (by) => (window.inbox.push(by), (inboxAt.value += by)),
        })
      if (params.has("inbox")) return () => [inboxNav(), Vue.h("output", { id: "at" }, String(inboxAt.value))]
      if (params.has("tabs")) return () => [
        Vue.h(ViewerTabs,{drops:folder.items.value,current:drop.value.id}),
        Vue.h("output",{id:"at"},drop.value.id),
      ]
      if (params.has("canvas")) {
        const canvas=Vue.ref({canvas:true,current:0,variants:[{id:"a",label:"One"},{id:"b",label:"Two"}]})
        function onCommand(command, index) {
          const state = canvas.value
          if (state.canvas && (command === "next" || command === "prev")) return
          state.canvas = command === "canvas"
          if (command === "show") state.current = index
          if (command === "next") state.current++
          if (command === "prev") state.current--
        }
        return () => Vue.h(ViewerTabs, { canvas: canvas.value, onCommand })
      }
      const docked = params.has("docked")
      return () => [
        Vue.h(Dock, { open: false, heading: "none", overlay: true, folded: params.has("zen"), docked, bare: docked }, {
          ...(docked ? { bar: () => Vue.h("textarea", { placeholder: "Add a comment" }) } : {}),
          ...(folder.shown.value ? { below: nav } : {}),
          ...(params.has("zen") ? { handle: () => "Drop" } : {}),
          toolbar: () => [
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
        Vue.h("iframe", { title: "Doc", sandbox: "", srcdoc: "<p>A framed doc</p>" }),
        shareOpen.value ? Vue.h("output", { id: "share" }, "Sharing") : null,
      ]
    },
  })
  const passthrough = { setup: (_, { slots }) => () => slots.default?.() }
  app.component("UiTooltip", passthrough)
  app.component("LazyViewerFolderCanvas", Canvas)
  app.component("UiModal", { setup: (_, { slots }) => () => Vue.h(Vue.Teleport, { to: "body" }, Vue.h("section", { role: "dialog", style: "position:fixed;inset:0;display:flex;flex-direction:column;background:white;z-index:100" }, slots.content())) })
  app.component("UiButton", { setup: (_, { slots, attrs }) => () => Vue.h("button", null, slots.default?.() ?? attrs["aria-label"]) })
  app.component("DropPreview", { render: () => null })
  app.component("ViewerFolderCells", FolderCells)
  app.config.globalProperties.pickerKey = pickerKey
  app.config.globalProperties.KIND_ICONS = KIND_ICONS
  app.component("UiPopover", {
    props: { open: Boolean, content: Object, reference: Object, ui: Object },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => () => Vue.h(PopoverRoot, {
      open: props.open,
      "onUpdate:open": (open) => emit("update:open", open),
    }, () => [
      Vue.h(PopoverTrigger, { asChild: true }, slots.default),
      Vue.h(PopoverPortal, null, () => Vue.h(PopoverContent, {
        ...props.content,
        reference: props.reference,
        class: props.ui?.content,
        "data-popover": "",
      }, slots.content)),
    ]),
  })
  app.component("UiDropdownMenu", {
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
  app.component("Icon", { props: ["name"], render: (icon) => Vue.h("span", { class: "iconify", "data-icon": icon.name }) })
  window.linkRenders = 0
  app.component("NuxtLink", {
    props: { to: String },
    setup: (props, { attrs, slots }) => () => {
      window.linkRenders++
      return Vue.h("a", { ...attrs, href: props.to }, slots.default?.())
    },
  })
  app.mount("#app")
`
const bundle = await build({
  configFile: false,
  resolve: { alias: { "~": root + "app" } },
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    {
      name: "folder-nav-fixture",
      enforce: "pre",
      resolveId(id) {
        return id.endsWith("fixture") ? "\0fixture" : modules.has(id) ? "\0" + id : undefined
      },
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

test("Zen peek keeps the folder count reachable from the toolbar", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  page.setDefaultTimeout(5000)
  await open(page, "?counter&zen")
  const handle = page.getByRole("button", { name: "Show tools" })
  const comments = page.getByRole("button", { name: "Comments", exact: true })
  const count = page.getByRole("button", { name: "Show the folder's items" })
  await handle.click()
  await comments.hover()
  await count.hover()
  await count.click()
  const list = page.getByRole("navigation", { name: "In Reviews" })
  const openFolder = list.getByRole("link", { name: "Open folder" })
  await openFolder.hover()
  await openFolder.focus()
  assert.equal(await comments.isVisible(), true)
  await page.keyboard.press("Escape")
  await list.waitFor({ state: "hidden" })
  await comments.focus()
  await count.focus()
  assert.equal(await count.evaluate((button) => button === document.activeElement), true)
  await page.locator("#at").click()
  await handle.waitFor()

  await handle.click()
  await count.hover()
  await page.mouse.move(0, 0)
  await handle.waitFor()
}, 30_000)

test("the folder list copies the folder and its link", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  page.setDefaultTimeout(5000)
  await open(page, "?counter&markup")
  await page.getByRole("button", { name: "Show the folder's items" }).click()
  const list = page.getByRole("navigation", { name: "In Reviews" })
  for (const name of ["Copy folder", "Copy folder link"])
    await list.getByRole("button", { name, exact: true }).click()
  assert.deepEqual(await page.evaluate(() => window.copies), [
    [
      "Folder copied",
      [
        "[Reviews](https://drop.test/d/f/reviews)",
        "",
        "- [Plan](https://drop.test/d/l0/s0)",
        "- [Pull request](https://drop.test/d/l1/s1)",
        "- [\\[Draft\\] \\_\\_init\\_\\_.py](https://drop.test/d/l2/s2)",
        "- [Second pull request](https://drop.test/d/l3/s3)",
      ].join("\n"),
    ],
    ["Folder link copied", "https://drop.test/d/f/reviews"],
  ])
  assert.equal(await list.isVisible(), true, "the list stays open for another copy")
}, 30_000)

test("the folder list can be tapped to reach items outside the dot window", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    reducedMotion: "reduce",
  })
  page.setDefaultTimeout(5000)
  await open(page, "?long")
  const dots = page.locator("[data-folder-nav]")
  await dots.getByRole("link").first().waitFor()
  assert.equal(await dots.getByRole("link").count(), 15)
  assert.equal(await dots.getByRole("button").count(), 0, "a phone shows only the dots")
  await dots.getByRole("link").first().tap()
  await dots.getByRole("button", { name: "Show the folder's items" }).tap()
  const list = page.getByRole("navigation", { name: "In Reviews" })
  await list.getByRole("link", { name: "Open folder" }).waitFor()
  const comments = page.getByRole("button", { name: "Comments", exact: true })
  await expect
    .poll(
      () =>
        comments.evaluate((button) => {
          const { x, y, width, height } = button.getBoundingClientRect()
          return Boolean(document.elementFromPoint(x + width / 2, y + height / 2)?.closest("[data-popover]"))
        }),
      { message: "The positioned list must receive taps where it covers the dock" },
    )
    .toBe(true)
  await list.getByRole("link", { name: "Item 30" }).tap()
  await page.locator("#at", { hasText: "d29" }).waitFor()
}, 30_000)

test("the folder list keeps title space when its container narrows without a viewport resize", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  await open(page, "?linked")
  await page.locator("[data-folder-nav]").waitFor()
  await page.keyboard.press("[")
  const list = page.getByRole("navigation", { name: "In Reviews" })
  const meta = list.locator('[title="Elsewhere"]')
  await list.evaluate((element) => {
    element.style.width = "720px"
  })
  assert.ok(await meta.isVisible())
  await list.evaluate((element) => {
    element.style.width = "399px"
  })
  assert.equal(await meta.isVisible(), false)
  const title = await list.getByText("Notes", { exact: true }).boundingBox()
  assert.ok(title?.width > 250, `Expected room for the title; got ${title?.width}px`)
})

test("the folder canvas fits all drops and remembers pan and zoom after opening one", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await open(page, "?counter&linked")
  const canvas = page.getByRole("button", { name: "Canvas" })
  await canvas.click()
  const dialog = page.getByRole("dialog")
  const first = dialog.getByRole("link").first()
  assert.equal(await dialog.getByRole("link").count(), 4)
  assert.equal(await dialog.getByRole("link", { name: "Notes" }).getAttribute("href"), "/drops/d2?in=f")
  await expect.poll(async () => (await first.boundingBox())?.width).toBe(320)
  const initial = await first.boundingBox()
  await dialog.getByRole("button", { name: "Zoom in" }).click()
  const enlarged = await first.boundingBox()
  assert.equal(enlarged.width, 400)
  await page.mouse.move(enlarged.x + 30, enlarged.y + 30)
  await page.mouse.down()
  await page.mouse.move(enlarged.x + 90, enlarged.y + 50, { steps: 4 })
  await page.mouse.up()
  const moved = await first.boundingBox()
  assert.equal(moved.x, enlarged.x + 60)
  assert.equal(moved.y, enlarged.y + 20)
  await dialog.getByRole("link", { name: "Notes" }).click()
  await page.locator("#at", { hasText: "d2" }).waitFor()
  await page.reload()
  await canvas.click()
  await expect.poll(() => first.boundingBox()).toEqual(moved)
  await dialog.getByRole("button", { name: "Fit" }).click()
  await expect.poll(() => first.boundingBox()).toEqual(initial)
  await dialog.getByRole("button", { name: "Close canvas" }).click()
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.locator('[data-usage="folder-list"]').count(), 1)
}, 30_000)

test("moving between tabs updates only the two highlights and keeps changed siblings current", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage()
  await open(page, "?long&tabs")
  const tabs = page.locator('[data-usage="related-tab"]')
  await tabs.first().waitFor()
  await page.evaluate(() => (window.linkRenders = 0))
  await page.keyboard.press("j")
  await page.locator("#at", { hasText: "d1" }).waitFor()
  assert.equal(await tabs.nth(1).getAttribute("aria-current"), "page")
  assert.equal(await tabs.first().getAttribute("aria-current"), null)
  assert.equal(await page.evaluate(() => window.linkRenders), 2)

  await page.evaluate(() => {
    const items = window.review.value.folderReview.items
    items[3] = { ...items[3], title: "Updated", linked: true, unseen: { count: 3 } }
  })
  const changed = tabs.nth(3)
  assert.equal(await changed.getAttribute("title"), "Updated")
  assert.equal(await changed.getAttribute("href"), "/drops/d3")
  assert.equal(await changed.textContent(), "Updated")
}, 30_000)

test("canvas tabs focus an option and return to the overview", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage()
  await open(page, "?canvas")
  const current = page.locator("nav [aria-current=page]")
  assert.equal(await current.innerText(), "Canvas")
  await page.getByRole("button", { name: "Canvas" }).click()
  await page.keyboard.press("ArrowRight")
  assert.equal(await current.innerText(), "One")
  await page.keyboard.press("Escape")
  await page.keyboard.press("ArrowLeft")
  assert.equal(await current.innerText(), "Two")
  await page.getByRole("button", { name: "Two" }).click()
  assert.equal(await current.innerText(), "Two")
  await page.keyboard.press("ArrowLeft")
  assert.equal(await current.innerText(), "One")
  await page.keyboard.press("ArrowRight")
  assert.equal(await current.innerText(), "Two")
  await page.keyboard.press("1")
  assert.equal(await current.innerText(), "One")
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await current.innerText(), "One")
  await page.keyboard.press("Escape")
  assert.equal(await current.innerText(), "Canvas")
  await page.keyboard.press("2")
  assert.equal(await current.innerText(), "Two")
  await page.getByRole("button", { name: "Canvas" }).click()
  assert.equal(await current.innerText(), "Canvas")
}, 30000)

test("a press that lands while the previous item loads moves the dot, and only the item the presses stop on opens", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  await open(page)
  const nav = page.locator("[data-folder-nav]")
  await nav.waitFor()
  await page.evaluate(() => {
    for (const _ of [1, 2]) window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }))
  })
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 3 of 4")
  assert.equal(await nav.locator('[aria-current="page"]').getAttribute("aria-label"), "Notes")
  await page.locator("#at", { hasText: "d2" }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.gone), ["/drops/d2"])
}, 30_000)

test("J and K step through the folder's items, a dot opens its item, [ opens the list, and J stops at the end", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  await open(page)
  const nav = page.locator("[data-folder-nav]")
  await nav.waitFor()
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 1 of 4")
  assert.deepEqual(await nav.getByRole("link").evaluateAll((dots) => dots.map((dot) => dot.ariaLabel)), [
    "Plan",
    "Pull request",
    "Notes",
    "Second pull request",
  ])

  await page.keyboard.press("j")
  await page.locator("#at", { hasText: "d1" }).waitFor()
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 2 of 4")
  await page.keyboard.press("k")
  await page.locator("#at", { hasText: "d0" }).waitFor()
  await nav.getByRole("link", { name: "Pull request", exact: true }).click()
  await page.locator("#at", { hasText: "d1" }).waitFor()

  await page.keyboard.press("[")
  const list = page.getByRole("navigation", { name: "In Reviews" })
  await list.waitFor()
  assert.deepEqual(
    await list
      .getByRole("listitem")
      .getByRole("link")
      .evaluateAll((links) =>
        links.map((link) => [
          [...link.children]
            .map((cell) => cell.textContent.trim())
            .filter(Boolean)
            .join(" "),
          link.getAttribute("aria-current"),
        ]),
      ),
    [
      ["Plan Markdown", null],
      ["Pull request Markdown", "page"],
      ["Notes Markdown", null],
      ["Second pull request Markdown", null],
    ],
  )
  await list.getByRole("link", { name: /Second pull request/ }).click()
  await page.locator("#at", { hasText: "d3" }).waitFor()
  await list.waitFor({ state: "detached" })
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 4 of 4")
  await page.keyboard.press("j")
  assert.equal(await page.locator("#at").textContent(), "d3")
}, 30_000)

test("on a computer the count and the up and down chevrons sit under the pill, and the count opens the list", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" })
  await open(page, "?counter")
  const nav = page.locator(".review-below [data-folder-nav]")
  await nav.waitFor()
  assert.equal(await nav.getByRole("link").count(), 0, "no dots")
  const pill = await page.getByRole("group", { name: "Document tools" }).boundingBox()
  assert.ok((await nav.boundingBox()).y >= pill.y + pill.height, "the row is under the pill")
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 1 of 4")
  assert.deepEqual(
    await nav
      .getByRole("button")
      .evaluateAll((buttons) => buttons.map((button) => [button.ariaLabel, button.disabled])),
    [
      ["Show the folder's items", false],
      ["Previous", true],
      ["Next", false],
      ["Canvas", false],
    ],
  )
  assert.equal((await nav.getByRole("button", { name: "Show the folder's items" }).textContent()).trim(), "1/4")
  const count = await nav.getByRole("button", { name: /folder's items/ }).boundingBox()
  const next = await nav.getByRole("button", { name: "Next" }).boundingBox()
  const width = next.x + next.width - count.x
  assert.ok(width <= 90, `the count and chevrons stay compact; got ${width}px`)
  await nav.getByRole("button", { name: "Next" }).click()
  await page.locator("#at", { hasText: "d1" }).waitFor()
  assert.equal((await nav.getByRole("button", { name: /folder's items/ }).textContent()).trim(), "2/4")
  await nav.getByRole("button", { name: "Previous" }).click()
  await page.locator("#at", { hasText: "d0" }).waitFor()
  await nav.getByRole("button", { name: /folder's items/ }).click()
  const list = page.getByRole("navigation", { name: "In Reviews" })
  await list.getByRole("link", { name: /Notes/ }).click()
  await page.locator("#at", { hasText: "d2" }).waitFor()
}, 30_000)

test("in a narrow window a mouse opens the folder list from the icon after the dots", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 600, height: 700 }, reducedMotion: "reduce" })
  page.setDefaultTimeout(5000)
  await open(page, "?long")
  const nav = page.locator("[data-folder-nav]")
  await nav.getByRole("link").first().waitFor()
  await nav.getByRole("button", { name: "Show folder items" }).click()
  await page.getByRole("navigation", { name: "In Reviews" }).getByRole("link", { name: "Item 30" }).click()
  await page.locator("#at", { hasText: "d29" }).waitFor()
}, 30_000)

test("on a phone a tap on the dots turns them into Previous, the count and Next in the same row, and a tap elsewhere turns them back", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    reducedMotion: "reduce",
  })
  await open(page)
  const nav = page.locator("[data-folder-nav]")
  await nav.getByRole("link", { name: "Notes" }).waitFor()
  const dots = await nav.boundingBox()
  await nav.getByRole("link", { name: "Notes" }).tap()
  await nav.getByRole("button", { name: "Next" }).waitFor()
  assert.equal(await page.locator("#at").textContent(), "d0", "the first tap only turns the dots into buttons")
  assert.equal(await nav.getByRole("link").count(), 0)
  assert.deepEqual(
    await nav.locator(".folder-arrow-icon").evaluateAll((icons) => icons.map((icon) => icon.dataset.icon)),
    ["i-mingcute-left-line", "i-mingcute-right-line"],
    "a phone's chevrons point sideways",
  )
  const steps = await nav.boundingBox()
  assert.deepEqual([steps.y, steps.height], [dots.y, dots.height], "the buttons keep the dots' row")
  assert.equal(await nav.evaluate((element) => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)")
  for (const button of await nav.getByRole("button").all())
    assert.ok((await button.boundingBox()).width >= 44, `${await button.getAttribute("aria-label")}: 44px wide`)
  await nav.getByRole("button", { name: "Next" }).tap()
  await page.locator("#at", { hasText: "d1" }).waitFor()
  assert.equal(await nav.getAttribute("aria-label"), "Reviews, 2 of 4")
  await nav.getByRole("button", { name: "Next" }).waitFor()
  await page.locator("#at").tap()
  await nav.getByRole("link", { name: "Pull request", exact: true }).waitFor()
  await nav.getByRole("link", { name: "Pull request", exact: true }).tap()
  await nav.getByRole("button", { name: "Next" }).waitFor()
  await page.frameLocator("iframe[title=Doc]").locator("p").tap()
  await nav.getByRole("link", { name: "Pull request", exact: true }).waitFor()
}, 30_000)

test("outside a folder the pill has no folder group, and a menu row that opens a dialog closes the menu", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  await open(page, "?outside")
  await page.getByRole("button", { name: "Comments", exact: true }).waitFor()
  assert.equal(await page.locator("[data-folder-nav]").count(), 0)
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
}, 30_000)

test("a framed doc hands J, K, L and [ to the viewer", async () => {
  await using browser = await chromium.launch()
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
}, 30_000)

test("a linked item in the public viewer can open its review folder", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  await open(page, "?linked&at=2&public&in=f")
  await page.locator("[data-folder-nav]").waitFor()
  await page.keyboard.press("[")
  const list = page.getByRole("navigation", { name: "In Reviews" })
  assert.equal(await list.getByRole("link", { name: "Open folder", exact: true }).getAttribute("href"), "/d/f/reviews")
}, 30_000)

test("an item linked from another folder is marked in the list and opens through this folder", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({ reducedMotion: "reduce" })
  await open(page, "?linked&at=1")
  await page.locator("[data-folder-nav]").waitFor()
  await page.keyboard.press("[")
  const list = page.getByRole("navigation", { name: "In Reviews" })
  await list.waitFor()
  assert.deepEqual(
    await list
      .getByRole("listitem")
      .getByRole("link")
      .evaluateAll((links) =>
        links.map((link) => [
          link.getAttribute("href"),
          link.querySelector("[data-linked]")?.getAttribute("aria-label"),
          [...link.children]
            .map((cell) => cell.textContent.trim())
            .filter(Boolean)
            .join(" "),
        ]),
      ),
    [
      ["/drops/d0", undefined, "Plan Markdown"],
      ["/drops/d1", undefined, "Pull request Markdown"],
      ["/drops/d2?in=f", "Linked from another folder", "Notes Elsewhere"],
      ["/drops/d3", undefined, "Second pull request Markdown"],
    ],
  )
  await page.keyboard.press("Escape")
  await page.keyboard.press("j")
  await page.locator("#at", { hasText: "d2" }).waitFor()
  assert.equal(await page.evaluate(() => window.wentTo), "/drops/d2?in=f")
})

test("over the Inbox the dots step past the last loaded row while more can load, and the count goes back to the list", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  })
  await open(page, "?inbox&at=2")
  const nav = page.locator("[data-folder-nav]")
  assert.equal(await nav.getByRole("link").count(), 3, "one dot for each loaded row")
  assert.equal(await nav.locator('[aria-current="page"]').count(), 1)
  await nav.getByRole("link", { name: "Notes" }).tap()
  const next = nav.getByRole("button", { name: "Next" })
  await next.waitFor()
  assert.equal(await next.isDisabled(), false, "the last loaded row is not the end while more can load")
  await nav.getByRole("button", { name: "Show the Inbox list" }).tap()
  await nav.getByRole("button", { name: "Previous" }).tap()
  await page.locator("#at", { hasText: "1" }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.inbox), ["list", -1])

  await open(page, "?inbox&at=2&last")
  await nav.getByRole("link", { name: "Notes" }).tap()
  await next.waitFor()
  assert.equal(await next.isDisabled(), true, "the Done list stops at its last row")
}, 30_000)

test("on a phone the comment field sits on the bottom edge, and a tap focuses it without opening the comments panel", async () => {
  await using browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  })
  await open(page, "?docked&outside")
  const bar = page.locator(".review-bar")
  const field = bar.getByPlaceholder("Add a comment")
  await field.waitFor()
  const box = await bar.boundingBox()
  assert.deepEqual([box.x, box.width, Math.round(box.y + box.height)], [0, 390, 844], "edge to edge, on the bottom")
  assert.equal(await page.locator(".review-toolbar").isVisible(), false, "no pill floats over the bar")
  await field.tap()
  assert.equal(await field.evaluate((element) => element === document.activeElement), true)
  assert.equal(await page.locator("#drop-comments").isVisible(), false, "typing opens no panel")
  assert.equal(await page.getByRole("dialog").count(), 0)

  await open(page, "?outside")
  await page.locator(".review-toolbar").waitFor()
  assert.equal(await page.locator(".review-bar").count(), 0, "without the bar the pill is all there is")
}, 30_000)
