import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { expect, test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"

// Mount the actual site frame, device frame and review dock. Only Nuxt services and unrelated UI are stubbed.
const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL("../../", import.meta.url))
const viewer = readFileSync(root + "app/components/DropViewer.vue", "utf8")
const navigateSite = transpileModule(viewer.match(/function navigateSite\([\s\S]*?\n\}/)[0], {}).outputText
const components = new Map()
const candidates = []
let styles = readFileSync(require.resolve("tailwindcss/preflight.css"), "utf8")
styles += readFileSync(root + "node_modules/@vite-hub/ui/dist/styles.css", "utf8")
for (const name of ["ViewerSite", "ViewerSiteComments", "ViewerSiteFrame", "ViewerDevice", "ViewerReviewDock"]) {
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
  components.set(name, code)
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
}
const utilities = await compile("@theme { --spacing: .25rem; --breakpoint-sm: 40rem; } @tailwind utilities;")
styles += utilities.build([...candidates, "absolute", "z-30", "fixed", "z-[60]"])

const entry = `
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  import Site from "ViewerSite"
  import Frame from "ViewerSiteFrame"
  import Comments from "ViewerSiteComments"
  import { useSitePreview } from "${root}app/composables/useSitePreview.ts"
  import { textValue } from "${root}shared/utils/text.ts"
  import Device from "ViewerDevice"
  import Dock from "ViewerReviewDock"
  import { useKeyboardOpen } from "${root}app/composables/useKeyboardOpen.ts"
  import { usePasteSend } from "${root}app/composables/usePasteSend.ts"
  import { frameScrollKey } from "${root}app/utils/frame-scroll-key.ts"
  Object.assign(window, Vue, VueUse, { frameScrollKey, useKeyboardOpen, usePasteSend })
  const route = Vue.reactive({ query: Object.fromEntries(new URLSearchParams(location.search)) })
  window.useRoute = () => route
  window.textValue = textValue
  window.useSetQuery = () => patch => {
    const url = new URL(location.href)
    for (const [key, value] of Object.entries(patch))
      value === undefined ? url.searchParams.delete(key) : url.searchParams.set(key, value)
    history.replaceState(null, "", url)
    route.query = Object.fromEntries(url.searchParams)
  }
  window.useRequestURL = () => new URL(location.href)
  window.useHerePath = () => Vue.ref(location.pathname + location.search)
  window.useMe = () => ({ data: Vue.ref(null) })
  window.useExtension = () => ({ prompt: Vue.ref(true), link: Vue.ref("/extension") })
  window.COMMENT_ICON = "comment"
  window.reviewing = Vue.ref(false)
  window.device = Vue.ref({ on: false, id: "iphone", width: 393, height: 852, zoom: null })
  window.useDeviceSize = () => device
  window.useHead = () => {}
  window.useNotify = () => ({})
  window.paletteOpened = 0
  window.usePaletteOpener = () => () => window.paletteOpened++
  window.injectDrop = () => undefined
  window.injectSiteCommentFields = () => ({ schema: Vue.ref(null), missing: Vue.ref([]), take: () => ({}) })
  window.injectDropComments = () => ({ canResolve: () => false })
  window.useTabCapture = () => ({ active: Vue.ref(false), exact: Vue.ref(true) })
  window.injectReviewDraft = () => ({ body: Vue.ref(""), clear() {}, images: { picks: Vue.ref([]) }, scope: Vue.ref("site") })
  const app = Vue.createApp({
    setup() {
      const dock = Vue.ref(null)
      const drop = Vue.ref({ title: "Site", siteUrl: "https://site.test", canComment: true, ...window.fixture?.drop })
      const comments = Vue.ref(window.fixture?.comments ?? [])
      const preview = window.preview = useSitePreview(drop, comments)
      const site = preview
      const threadComment = Vue.computed(() => preview.scoped(comments.value).find(item => item.n === Number(route.query.comment)))
      const threadVisible = Vue.ref(true)
      const hideComments = () => threadVisible.value = false
      ${navigateSite}
      return () => [
        Vue.h(Site, {
          drop: drop.value, comments: preview.scoped(comments.value), screenshots: new Map(),
          address: preview.address.value?.href, build: preview.build.value, reviewing: reviewing.value,
          dockTop: dock.value?.top, onNavigate: navigateSite, onComment: () => reviewing.value = true,
          onBrowse: () => reviewing.value = false, onCommit: preview.identify,
          onCopyLink: comment => window.copied = preview.link("https://drop.test/", comment),
        }),
        threadVisible.value && threadComment.value && Vue.h("aside", { "aria-label": "Linked thread" }, threadComment.value.body),
        Vue.h(Dock, { ref: dock, open: false, heading: "none" }, {
          toolbar: () => ["Preview tools", "Device mode", "Comments", "Details", "Share"].map(label =>
            Vue.h("button", { style: { display: "inline-flex", flexShrink: 0 } }, label)),
        }),
      ]
    },
  })
  app.component("ViewerDevice", Device)
  app.component("ViewerSiteFrame", Frame)
  app.component("ViewerSiteComments", Comments)
  app.component("UiTooltip", { setup: (_, { slots }) => () => slots.default() })
  app.component("UiButton", { props: ["label", "icon", "to"], setup: (props, { attrs }) => () =>
    Vue.h(props.to ? "a" : "button", { ...attrs, href: props.to }, props.label || "←") })
  app.component("UiInput", { props: ["modelValue"], setup: (props, { emit }) => () =>
    Vue.h("input", { value: props.modelValue, onInput: event => emit("update:modelValue", event.target.value) }) })
  app.mount("#app")
`
components.set(
  "fixture-ui",
  `
  export * from "${root}node_modules/@vite-hub/ui/dist/parts/components/device-frame.js"
  export * from "${root}node_modules/@vite-hub/ui/dist/parts/components/relative-time.js"
`,
)
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: {
    alias: [
      { find: "#shared", replacement: root + "shared" },
      { find: /^vite-hub\/ui$/, replacement: "fixture-ui" },
    ],
  },
  plugins: [
    {
      name: "site-device-fixture",
      resolveId: (id) => (id.endsWith("fixture") ? "\0fixture" : components.has(id) ? "\0" + id : undefined),
      load: (id) => (id === "\0fixture" ? entry : components.get(id.slice(1))),
    },
  ],
  build: { write: false, lib: { entry: "\0fixture", formats: ["es"] } },
})
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(
  (item) => item.type === "chunk" && item.isEntry,
).code

for (const touch of [true, false])
  test(`site device controls clear the ${touch ? "touch phone" : "desktop"} review dock`, async () => {
    const browser = await chromium.launch()
    try {
      const viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }
      const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: "reduce" })
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url())
        if (url.hostname === "site.test")
          return route.fulfill({
            contentType: "text/html",
            body: "<style>body{margin:0;background:#111;color:white}button{position:fixed;bottom:0;left:calc(50% - 50px);width:100px;height:44px}</style><button onclick=\"this.textContent='Clicked'\">Footer</button>",
          })
        if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
        return route.fulfill({
          contentType: "text/html",
          body: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles}
        #app{position:relative;display:flex;flex-direction:column;height:calc(100dvh - 48px);margin-top:48px}
        .review-toolbar{background:white}input{width:100%}</style><div id="app"></div>
        <script>document.documentElement.appendChild(document.createElement('vitehub-pill')).setAttribute('edge','bottom')</script>
        <script type="module" src="/fixture.js"></script>`,
        })
      })
      const page = await context.newPage()
      await page.goto("https://drop.test/")
      const frame = page.locator("iframe")
      await frame.waitFor({ timeout: 5000 })
      assert.equal(
        Math.round((await frame.boundingBox()).y + (await frame.boundingBox()).height),
        viewport.height,
        "ordinary browsing fills the viewer beneath the pill",
      )
      assert.equal(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), touch)
      await page.evaluate(() => (device.value = { ...device.value, on: true }))
      await page.locator('[data-slot="device-frame"][data-on]').waitFor()
      await page.waitForFunction(
        () => document.querySelector('[data-slot="device-frame-page"]').style.transform !== "scale(1)",
      )
      const toolbar = await page.getByRole("group", { name: "Document tools" }).boundingBox()
      if (touch) assert.ok(toolbar.height >= 100, "the default bottom mark wraps the touch dock")
      const grip = page.locator('[data-slot="device-frame-handle"][data-edge="y"]')
      const gripBox = await grip.boundingBox()
      assert.ok(
        gripBox.y + gripBox.height <= toolbar.y,
        `resize grip ends at ${gripBox.y + gripBox.height}, dock starts at ${toolbar.y}`,
      )
      const footer = page.frameLocator("iframe").getByRole("button", { name: "Footer" })
      if (touch) await footer.tap()
      else await footer.click()
      assert.equal(await page.frameLocator("iframe").getByRole("button", { name: "Clicked" }).textContent(), "Clicked")
      assert.equal(
        await grip.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return (
            document
              .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
              ?.closest('[role="separator"]') === el
          )
        }),
        true,
        "the bottom resize grip is reachable",
      )
    } finally {
      await browser.close()
    }
  }, 30_000)

test("under Comments, scroll keys in Drop's window scroll the site through its review script", async () => {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: "reduce" })
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.hostname === "site.test")
        return route.fulfill({
          contentType: "text/html",
          body: '<style>body{margin:0;height:5000px}</style><p>Long page</p><script src="https://drop.test/review.js"></script>',
        })
      if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
      if (url.pathname !== "/") return route.fulfill({ status: 404 })
      return route.fulfill({
        contentType: "text/html",
        body: `<style>${styles} #app{display:flex;flex-direction:column;height:100vh}</style><div id="app"></div>
        <script type="module" src="/fixture.js"></script>`,
      })
    })
    const page = await context.newPage()
    await page.goto("https://drop.test/")
    await page.locator("iframe").waitFor({ timeout: 5000 })
    const site = page.frames().find((frame) => frame.url().startsWith("https://site.test"))
    await site.waitForFunction(() => window.__dropReview === true, null, { timeout: 5000 })
    await page.evaluate(() => (reviewing.value = true))
    // The layer over the frame takes the pointer, so focus stays in Drop's window.
    await page.locator(".cursor-crosshair").waitFor()
    await page.locator(".cursor-crosshair").click({ position: { x: 5, y: 5 } })
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowDown")
    await site.waitForFunction(() => scrollY === 80, null, { timeout: 5000 })
    await page.keyboard.press("End")
    await site.waitForFunction(() => scrollY === document.scrollingElement.scrollHeight - innerHeight, null, {
      timeout: 5000,
    })
    // A key typed in the address bar stays there.
    await page.getByLabel("Address of the page under review").focus()
    await page.keyboard.press("Home")
    await page.waitForTimeout(200)
    assert.notEqual(await site.evaluate(() => scrollY), 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("Ctrl+K on the site under review opens Drop's palette once Drop answers its review script", async () => {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 } })
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.hostname === "site.test")
        return route.fulfill({
          contentType: "text/html",
          body: '<p>Page</p><script src="https://drop.test/review.js"></script>',
        })
      if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
      if (url.pathname !== "/") return route.fulfill({ status: 404 })
      return route.fulfill({
        contentType: "text/html",
        body: `<style>${styles} #app{display:flex;flex-direction:column;height:100vh}</style><div id="app"></div>
        <script type="module" src="/fixture.js"></script>`,
      })
    })
    const page = await context.newPage()
    await page.goto("https://drop.test/")
    await page.locator("iframe").waitFor({ timeout: 5000 })
    const site = page.frames().find((frame) => frame.url().startsWith("https://site.test"))
    await site.waitForFunction(() => window.__dropReview === true, null, { timeout: 5000 })
    await site.click("p")
    // The script's "review-ready" and Drop's "hello" cross while the page settles.
    await page.waitForTimeout(300)
    // Headless Chromium isn't a Mac, so the palette's key is Ctrl+K.
    await page.keyboard.press("Control+k")
    await page.waitForFunction(() => window.paletteOpened === 1, null, { timeout: 5000 })
    await page.keyboard.press("k")
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => window.paletteOpened), 1)
  } finally {
    await browser.close()
  }
}, 30_000)

test("the review script's pill sits above Drop's dock, which covers the bottom of the site frame", async () => {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 } })
    await context.addInitScript(() => {
      const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
      Element.prototype.attachShadow = function (init) {
        return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
      }
    })
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.hostname === "site.test")
        return route.fulfill({
          contentType: "text/html",
          body: '<p>Page</p><script src="https://drop.test/review.js"></script>',
        })
      if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
      if (url.pathname !== "/") return route.fulfill({ status: 404 })
      return route.fulfill({
        contentType: "text/html",
        body: `<style>${styles} #app{display:flex;flex-direction:column;height:100vh}</style><div id="app"></div>
        <script type="module" src="/fixture.js"></script>`,
      })
    })
    const page = await context.newPage()
    await page.goto("https://drop.test/")
    const pill = page.frameLocator("iframe").locator("drop-review drop-review-pill")
    await pill.locator("button.mark").waitFor({ timeout: 5000 })
    const dock = page.getByRole("group", { name: "Document tools" })
    const gap = async () => {
      const [above, below] = await Promise.all([pill.boundingBox(), dock.boundingBox()])
      return Math.round(below.y - above.y - above.height)
    }
    await expect.poll(gap, { timeout: 5000 }).toBe(8)
  } finally {
    await browser.close()
  }
}, 30_000)

const buildUrl = "https://pr42.preview.test"
const commit = "abc1234".repeat(5) + "abc12"
const details = "/plans?billing=yearly&team=a%2Bb#compare"
async function review(browser, { canComment = true, blocked = false, redirects = false, deployed = commit } = {}) {
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.setDefaultTimeout(5000)
  const comments = [buildUrl + details, "https://pr43.preview.test/about"].map((url, i) => ({
    n: i + 1,
    id: String(i + 1),
    page: url,
    build: i ? { pr: "43", commit: "123abcd" } : undefined,
    body: i ? "Another build" : "Which price includes tax?",
    authorName: "Ada",
    authorId: "ada",
    resolved: false,
    replies: [],
    createdAt: 1,
  }))
  const fixture = { drop: { siteUrl: "https://*.preview.test", canComment }, comments }
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (redirects && url.origin === buildUrl && url.pathname === "/plans")
      return route.fulfill({
        contentType: "text/html",
        body: `<script>location.replace(${JSON.stringify(`/plans/${url.search}`)} + location.hash)</script>`,
      })
    if (url.hostname.endsWith(".preview.test"))
      return route.fulfill({
        contentType: "text/html",
        headers: blocked ? { "X-Frame-Options": "DENY" } : {},
        body: `<meta name="vitehub:build" content='${url.origin === buildUrl ? JSON.stringify({ repository: "example/store", commit: deployed }) : "{}"}'>
             <button onclick="history.pushState({}, '', '/billing?tab=tax#vat'); this.textContent='Moved'">Next</button>
             <script src="https://drop.test/review.js"></script>`,
      })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>${styles} #app{display:flex;flex-direction:column;height:100vh}</style>
      <div id="app"></div><script>window.fixture=${JSON.stringify(fixture)}</script><script type="module" src="/fixture.js"></script>`,
    })
  })
  return { page, errors }
}

test("a wildcard review chooses a build, copies a page comment and reopens its exact address", async () => {
  const browser = await chromium.launch()
  try {
    const { page, errors } = await review(browser)
    await page.goto("https://drop.test/")
    await page.getByRole("heading", { name: "Choose a preview" }).waitFor()
    assert.equal(await page.locator("iframe").count(), 0)
    assert.equal(await page.getByText("Install the extension").isVisible(), false)
    const input = page.getByLabel("Address to review")
    await input.fill("https://pr42.preview.test.evil.test/")
    await input.press("Enter")
    await page.getByRole("alert").waitFor()
    assert.equal(await page.locator("iframe").count(), 0)
    await input.fill(buildUrl + "/")
    await input.press("Enter")
    await page.waitForURL((url) => url.searchParams.get("commit") === commit)
    await page.getByRole("button", { name: "Comment", exact: true }).click()
    await page.locator(".cursor-crosshair").waitFor()
    await page.getByRole("button", { name: "Browse" }).click()
    await page.getByRole("button", { name: "Review overview" }).click()
    assert.equal(await page.getByText("Another build").count(), 0)
    await page.getByLabel("Copy link to comment #1").click()
    const link = new URL(await page.evaluate(() => window.copied))
    assert.equal(link.searchParams.get("preview"), "pr42")
    assert.equal(link.searchParams.get("commit"), commit)
    assert.equal(link.searchParams.get("comment"), "1")
    assert.equal(link.searchParams.get("path"), details)
    await page.goto(link.href)
    const direct = page.getByRole("link", { name: "Open page in new tab" })
    assert.equal(await direct.getAttribute("href"), buildUrl + details)
    await page.goto("https://drop.test/?comment=1")
    assert.equal(await direct.getAttribute("href"), buildUrl + details)
    await page.waitForURL((url) => url.searchParams.get("commit") === commit)
    await page.evaluate(() => window.useSetQuery()({ comment: 2, commit: undefined }))
    const switched = new URL(await page.evaluate(() => preview.link("https://drop.test/")))
    assert.equal(switched.searchParams.get("preview"), "pr43")
    assert.equal(switched.searchParams.get("commit"), "123abcd")
    await page.goto("https://drop.test/?comment=2")
    await page.getByText("PR #43 · 123abcd").waitFor()
    const restored = new URL(await page.evaluate(() => preview.link("https://drop.test/")))
    assert.equal(restored.searchParams.get("pr"), "43")
    assert.equal(restored.searchParams.get("commit"), "123abcd")
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("in-frame navigation updates the shared page without reloading the preview", async () => {
  const browser = await chromium.launch()
  try {
    const { page, errors } = await review(browser)
    await page.goto("https://drop.test/?preview=pr42&pr=42&commit=abc1234")
    const frame = page.frameLocator("iframe")
    await frame.getByText("Next").click()
    const path = "/billing?tab=tax#vat"
    await page.waitForURL((url) => url.searchParams.get("path") === path)
    assert.equal(await frame.getByRole("button", { name: "Moved" }).count(), 1)
    assert.equal(await page.evaluate(() => preview.page.value), buildUrl + path)
    const copied = await page.evaluate(() => preview.link("https://drop.test/"))
    const address = page.getByLabel("Address of the page under review")
    await address.fill(buildUrl + "/")
    await address.press("Enter")
    await frame.getByText("Next").waitFor()
    await page.goto(copied)
    assert.equal(await page.getByLabel("Address of the page under review").inputValue(), buildUrl + path)
    await page.getByText("PR #42 · abc1234").waitFor()
    await address.fill("https://pr43.preview.test/")
    await address.press("Enter")
    await page.waitForURL("https://drop.test/?preview=pr43")
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("a linked thread survives an initial redirect but closes on later browsing", async () => {
  const browser = await chromium.launch()
  try {
    const deployed = "789def0".repeat(5) + "789de"
    const { page, errors } = await review(browser, { redirects: true, deployed })
    await page.goto("https://drop.test/?comment=1&pr=42&commit=abc1234")
    const direct = page.getByRole("link", { name: "Open page in new tab" })
    await page.waitForFunction(() => preview.address.value.pathname === "/plans/")
    assert.equal(new URL(await direct.getAttribute("href")).pathname, "/plans/")
    const thread = page.getByRole("complementary", { name: "Linked thread" })
    assert.equal(await thread.textContent(), "Which price includes tax?")
    assert.equal(new URL(page.url()).searchParams.get("comment"), "1")
    const copied = new URL(await page.evaluate(() => preview.link("https://drop.test/")))
    assert.equal(copied.searchParams.get("commit"), deployed)
    await page.frameLocator("iframe").getByRole("button", { name: "Next" }).click()
    await page.waitForURL((url) => !url.searchParams.has("comment") && url.searchParams.has("path"))
    await thread.waitFor({ state: "hidden" })
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("submitting the original preview address retries it after an initial redirect", async () => {
  const browser = await chromium.launch()
  try {
    const { page, errors } = await review(browser, { redirects: true })
    await page.goto("https://drop.test/?preview=pr42&path=/plans")
    await page.waitForFunction(() => preview.address.value.pathname === "/plans/")
    await page.route(buildUrl + "/plans", (route) => route.fulfill({ contentType: "text/html", body: "Plans" }))
    const address = page.getByRole("textbox", { name: "Address of the page under review" })
    await address.fill(buildUrl + "/plans")
    await address.press("Enter")
    await page.frameLocator("iframe").getByText("Plans", { exact: true }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 20_000)

test("a read-only link has an escape from a blocked frame and ignores another build's thread", async () => {
  const browser = await chromium.launch()
  try {
    const { page, errors } = await review(browser, { canComment: false, blocked: true })
    await page.goto("https://drop.test/?preview=pr42&path=/plans&comment=2")
    const direct = page.getByRole("link", { name: "Open page in new tab" })
    assert.equal(await direct.getAttribute("href"), buildUrl + "/plans")
    assert.equal(await direct.getAttribute("target"), "_blank")
    assert.equal(await page.getByRole("button", { name: "Comment", exact: true }).count(), 0)
    await page.getByRole("button", { name: "Review overview" }).click()
    assert.equal(await page.getByText("Another build").count(), 0)
    assert.equal(await page.getByText("Install the extension").count(), 0)
    await page.getByRole("button", { name: "All previews" }).click()
    await page.getByRole("heading", { name: "Choose a preview" }).waitFor()
    assert.equal(new URL(page.url()).search, "")
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 20_000)
