import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium, firefox } from "playwright"
import sharp from "sharp"
import { expect, test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { transpileModule, ModuleKind } from "typescript"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"
import { reviewQuery } from "../../shared/review.ts"
import { pickFromMenu, pinAction } from "./pill-menu.mjs"

// Mount the real copy page in Drop's popup, with only Nuxt's shell and API replaced.
const require = createRequire(import.meta.url)
const vue = readFileSync(require.resolve("vue/dist/vue.esm-browser.prod.js"), "utf8")
const source = readFileSync(new URL("../../app/pages/review/open.vue", import.meta.url), "utf8")
const { descriptor } = parse(source)
const copyPage = transpileModule(compileScript(descriptor, { id: "review-open", inlineTemplate: true }).content, {
  compilerOptions: { module: ModuleKind.ESNext },
}).outputText.replaceAll("import.meta.client", "true")

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }
const THREADS = [
  {
    n: 1,
    body: "Too tight",
    author: { name: "Ada" },
    resolved: false,
    createdAt: 0,
    element: { selector: "h1" },
    images: [],
    replies: [],
  },
]

// Drop's answers by path, over the default threads; `frame` puts the site in a Drop page, as Drop's site review does.
async function open(
  browser,
  attributes = "",
  { api = {}, frame = false, touch = false, threads = THREADS, html = "", path = "/" } = {},
) {
  const context = await browser.newContext({ viewport: { width: touch ? 320 : 900, height: 600 }, hasTouch: touch })
  // The toolbar's shadow root is closed; opened here so the test can reach it. A connected reviewer.
  await context.addInitScript(
    ({ drop }) => {
      const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
      Element.prototype.attachShadow = function (init) {
        return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
      }
      if (!sessionStorage.getItem("drop-review:" + drop))
        sessionStorage.setItem(
          "drop-review:" + drop,
          JSON.stringify({ token: "t", expiresAt: Date.now() + 3600_000, name: "Ada" }),
        )
    },
    { drop: DROP },
  )
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin === SITE)
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><h1>Pro</h1>${html}<dialog id="site-dialog">Site dialog</dialog><div id="site-popover" popover="auto">Site controls</div><script src="${DROP}/review.js" ${attributes}></script>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js")
      return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: REVIEW_SCRIPT })
    if (url.pathname === "/frame")
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><iframe src="${SITE}${path}"></iframe>` })
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    if (Object.hasOwn(api, url.pathname)) return api[url.pathname](route)
    return route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify({ threads }) })
  })
  const page = await context.newPage()
  await page.goto(frame ? DROP + "/frame" : SITE + path)
  const pill = (frame ? page.frameLocator("iframe") : page).locator("drop-review drop-review-pill")
  // The mark shows in either state; a collapsed pill hides its buttons.
  await pill.locator("button.mark").waitFor()
  return { context, page, pill, mark: pill.locator("button.mark") }
}

const place = (pill) =>
  pill.evaluate((el) => [el.getAttribute("edge"), el.style.getPropertyValue("--at"), el.hasAttribute("collapsed")])

test("a tall thread opens to the left of a right-edge anchor when it fits", async () => {
  const browser = await chromium.launch()
  try {
    const replies = Array.from({ length: 10 }, (_, index) => ({
      id: "reply-" + index,
      body: "A reply to the heading",
      author: { name: "Bo" },
      createdAt: 0,
      images: [],
    }))
    const { page, pill } = await open(browser, "", {
      html: "<style>h1 { position: fixed; left: 710px; top: 281px; margin: 0; }</style>",
      threads: [{ ...THREADS[0], replies }],
    })
    await pickFromMenu(pill, "list")
    const thread = page.locator("drop-review .thread")
    await thread.getByText("Too tight").waitFor()
    const [card, anchor] = await Promise.all([thread.boundingBox(), page.locator("h1").boundingBox()])
    assert.ok(card.x + card.width < anchor.x, "the card leaves the heading visible on its right")
  } finally {
    await browser.close()
  }
})

test("hover and arrow keys each take over the comment preview", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, "", {
      html: '<h2 id="second">Second heading</h2>',
      threads: [...THREADS, { ...THREADS[0], n: 2, body: "Second comment", element: { selector: "#second" } }],
    })
    const list = page.getByRole("dialog", { name: "Comments on this page" })
    const outline = page.locator("drop-review div.mark")
    const previewTop = async () => (await outline.boundingBox())?.y
    const headingTop = async (selector) => (await page.locator(selector).boundingBox()).y - 3
    await pickFromMenu(pill, "list")
    await page.keyboard.press("ArrowDown")
    await list.locator(":focus").getByText("Second comment").waitFor()
    await expect.poll(previewTop).toBe(await headingTop("#second"))
    await list.getByRole("button", { name: /Too tight/ }).hover()
    await expect.poll(previewTop).toBe(await headingTop("h1"))
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("ArrowDown")
    await expect.poll(previewTop).toBe(await headingTop("#second"))
  } finally {
    await browser.close()
  }
})

test("one open comment keeps resolved and outdated threads reachable from the list", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, "", {
      touch: true,
      threads: [
        ...THREADS,
        { ...THREADS[0], n: 2, resolved: true, canResolve: true, images: [], body: "Fixed" },
        { ...THREADS[0], n: 3, element: { selector: "#gone" }, body: "Old" },
      ],
    })
    const list = page.getByRole("dialog", { name: "Comments on this page" })
    const toggle = list.getByRole("button", { name: "1 resolved · 1 outdated" })
    await pickFromMenu(pill, "list")
    assert.equal(await list.getByRole("button").count(), 2)
    assert.equal(await list.evaluate((node) => node.scrollWidth <= node.clientWidth), true)
    await toggle.tap()
    assert.equal(await toggle.getAttribute("aria-expanded"), "true")
    await list.getByText("Fixed").tap()
    await page.getByRole("button", { name: "Reopen" }).waitFor()
    await page.keyboard.press("Escape")
    assert.equal(await toggle.getAttribute("aria-expanded"), "true")
    await page.touchscreen.tap(10, 10)
    assert.ok(await list.isHidden())
    await pickFromMenu(pill, "list")
    assert.equal(await toggle.getAttribute("aria-expanded"), "false")
  } finally {
    await browser.close()
  }
}, 20_000)

test(
  "the toolbar is ViteHub's page pill: it starts where the tag says, drags to an edge, collapses, and remembers",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const { context, page, pill, mark } = await open(browser, 'data-edge="top" data-at="0" data-collapsed', {
        threads: [...THREADS, { ...THREADS[0], n: 2, element: null, body: "Whole page" }],
      })
      assert.deepEqual(await place(pill), ["top", "0", true])
      assert.equal(await mark.getAttribute("aria-label"), "Show Drop review tools")
      await mark.click()
      assert.deepEqual(await place(pill), ["top", "0", false])
      // The mark slides back to the end of the bar as it opens.
      await page.waitForTimeout(400)

      const box = await mark.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      for (const [x, y] of [
        [450, 300],
        [890, 300],
      ])
        await page.mouse.move(x, y, { steps: 4 })
      await page.mouse.up()
      const [edge, at] = await place(pill)
      assert.equal(edge, "right")
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("drop-review-dock"))), {
        edge: "right",
        at: Number(at),
      })

      // The comment list opens beside the pill, on its edge.
      await pickFromMenu(pill, "list")
      const list = page.locator("drop-review .list")
      const [listBox, pillBox] = [await list.boundingBox(), await pill.locator("[slot=review]").boundingBox()]
      assert.ok(listBox.x + listBox.width < pillBox.x, "the list sits left of a pill on the right edge")

      // The browser's place wins over the tag on the next load.
      await page.reload()
      await pill.locator("button.mark").waitFor()
      assert.deepEqual(await place(pill), ["right", at, false])
      await context.close()
    } finally {
      await browser.close()
    }
  },
)

test("the pill steps aside while a spot is picked and comes back after", async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, pill } = await open(browser)
    assert.deepEqual(await place(pill), ["bottom", "50", false])
    const comments = pill.getByRole("button", { name: /^Comments\b/ })
    await comments.click()
    await page.locator("drop-review .draw").waitFor()
    assert.equal(await pill.isVisible(), false)
    await page.keyboard.press("Escape")
    await comments.waitFor()
    assert.equal(await pill.isVisible(), true)
    await context.close()
  } finally {
    await browser.close()
  }
})

test("keyboard More and Marker preserve a site's auto popover", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    const more = pill.getByRole("button", { name: "More", exact: true })
    const sitePopover = page.locator("#site-popover")
    await sitePopover.evaluate((element) => element.showPopover())
    await more.press("Enter")
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("true")
    assert.equal(await sitePopover.isVisible(), true)
    await page.keyboard.press("Enter")
    await page.locator("drop-review .paint").waitFor()
    assert.equal(await sitePopover.isVisible(), true)
  } finally {
    await browser.close()
  }
})

test("More toggles closed after the pill moves into a site modal", async () => {
  const browser = await chromium.launch()
  try {
    const { page } = await open(browser)
    await page.locator("#site-dialog").evaluate((dialog) => dialog.showModal())
    const more = page.locator("#site-dialog drop-review-pill").getByRole("button", { name: "More", exact: true })
    await more.click()
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("true")
    await more.click()
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
  } finally {
    await browser.close()
  }
})

test("middle-clicking outside More dismisses it in Firefox", { timeout: 20_000 }, async () => {
  const browser = await firefox.launch()
  try {
    const { page, pill } = await open(browser)
    const more = pill.getByRole("button", { name: "More", exact: true })
    await more.click()
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("true")
    await page.getByRole("heading", { name: "Pro" }).click({ button: "middle" })
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
  } finally {
    await browser.close()
  }
})

test("the Measure shortcut dismisses More and reopening shows the new state", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    const more = pill.getByRole("button", { name: "More", exact: true })
    const measure = pill.locator("[data-item=measure]")
    const gauge = page.locator("drop-review .gauge")
    await more.click()
    await expect.poll(() => measure.getAttribute("aria-checked")).toBe("false")
    await page.keyboard.press("s")
    await gauge.waitFor()
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
    await more.click()
    await expect.poll(() => measure.getAttribute("aria-checked")).toBe("true")
    await page.keyboard.press("s")
    await gauge.waitFor({ state: "hidden" })
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
  } finally {
    await browser.close()
  }
})

test("Escape closes More before it stops Measure", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    const more = pill.getByRole("button", { name: "More", exact: true })
    const gauge = page.locator("drop-review .gauge")
    await pickFromMenu(pill, "measure")
    await gauge.waitFor()
    await more.press("Enter")
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("true")
    await page.keyboard.press("Escape")
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
    assert.equal(await gauge.isVisible(), true)
    assert.equal(await more.evaluate((button) => button.getRootNode().activeElement === button), true)
    await page.keyboard.press("Escape")
    await gauge.waitFor({ state: "hidden" })
  } finally {
    await browser.close()
  }
})

test("the 320px touch pill keeps More tappable when Copy prompt is shown", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, 'data-edge="bottom"', {
      touch: true,
      threads: [{ ...THREADS[0], waiting: true }],
    })
    assert.equal(await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches), true)
    await pill.getByRole("button", { name: "Copy prompt" }).waitFor()
    const more = pill.getByRole("button", { name: "More", exact: true })
    const box = await more.boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= 320)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("true")
    await page.touchscreen.tap(20, 100)
    await expect.poll(() => more.getAttribute("aria-expanded")).toBe("false")
  } finally {
    await browser.close()
  }
})

test("Copy prompt shows on a page with no comments while the site has some waiting", async () => {
  const browser = await chromium.launch()
  try {
    const comments = (route) =>
      route.fulfill({
        contentType: "application/json",
        headers: CORS,
        body: JSON.stringify({ threads: [], waiting: 2 }),
      })
    const { pill } = await open(browser, "", { api: { "/api/review/comments": comments } })
    await pill.getByRole("button", { name: "Copy prompt" }).waitFor()
  } finally {
    await browser.close()
  }
})

test(
  "Copy full screenshot pastes the original screenshot with just this thread's box as one PNG attachment",
  { timeout: 20_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const body = await sharp({ create: { width: 800, height: 300, channels: 3, background: "#339966" } })
        .webp({ lossless: true })
        .toBuffer()
      const { page, context, pill } = await open(browser, "", {
        threads: [
          ...THREADS,
          {
            ...THREADS[0],
            n: 9,
            body: "Wrong price",
            screenshot: "price",
            box: { ox: 250, oy: 100, ow: 500, oh: 600 },
          },
        ],
        api: {
          "/api/review/images/price": (route) => {
            assert.equal(route.request().headers().authorization, "Bearer t")
            return route.fulfill({ contentType: "image/webp", headers: CORS, body })
          },
        },
      })
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
      await pickFromMenu(pill, "list")
      await page.getByRole("dialog", { name: "Comments on this page" }).getByText("Wrong price").click()
      const thumbnail = page.getByRole("link", { name: "View full screenshot" })
      await thumbnail.waitFor()
      const crop = await thumbnail.boundingBox()
      const selection = await thumbnail.locator(".selection").boundingBox()
      assert.ok(selection.x > crop.x && selection.x + selection.width < crop.x + crop.width)
      assert.ok(selection.y > crop.y && selection.y + selection.height < crop.y + crop.height)
      await thumbnail.click()
      const zoom = page.getByRole("dialog", { name: "Screenshot" })
      const control = (name) => zoom.getByRole("button", { name })
      await zoom.locator(".selection").waitFor()
      const detail = await zoom.locator("img").boundingBox()
      await control("Fit").click()
      const fit = await zoom.locator("img").boundingBox()
      assert.ok(fit.width < detail.width)
      await control("Zoom in").click()
      assert.ok((await zoom.locator("img").boundingBox()).width > fit.width)
      await control("Selection").click()
      await control("Copy full screenshot").click()
      await zoom.getByText("Full screenshot copied.").waitFor()
      await page.keyboard.press("Escape")
      await page.evaluate(() => {
        const field = document.body.appendChild(document.createElement("input"))
        field.focus()
        field.addEventListener("paste", (event) => {
          window.files = [...event.clipboardData.files]
        })
      })
      await page.keyboard.press("Control+v")
      const pasted = await page.evaluate(async () => {
        const [file] = window.files
        const image = await createImageBitmap(file)
        const canvas = new OffscreenCanvas(image.width, image.height)
        const ctx = canvas.getContext("2d")
        ctx.drawImage(image, 0, 0)
        const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data]
        return {
          file: [window.files.length, file.type, image.width, image.height],
          original: [pixel(50, 50), pixel(400, 100)],
          edges: [pixel(200, 150), pixel(600, 150), pixel(400, 30), pixel(400, 210)],
        }
      })
      assert.deepEqual(pasted.file, [1, "image/png", 800, 300])
      for (const pixel of pasted.original) assert.deepEqual(pixel, [51, 153, 102, 255])
      for (const pixel of pasted.edges) assert.notDeepEqual(pixel, pasted.original[0])
    } finally {
      await browser.close()
    }
  },
)

test("the toolbar's Copy link opens Drop's copy page with the token, so the site never sees the review's link", async () => {
  const browser = await chromium.launch()
  try {
    const { context, pill } = await open(browser)
    const [popup] = await Promise.all([context.waitForEvent("page"), pickFromMenu(pill, "copy")])
    assert.equal(popup.url(), DROP + "/review/open?copy#t")
    await context.close()
  } finally {
    await browser.close()
  }
})

test("the toolbar's Open in Drop opens the review in a new tab, with the token Drop reads", async () => {
  const browser = await chromium.launch()
  try {
    const { context, pill } = await open(browser)
    const [popup] = await Promise.all([context.waitForEvent("page"), pickFromMenu(pill, "open")])
    assert.equal(popup.url(), DROP + "/review/open#t")
    await context.close()
  } finally {
    await browser.close()
  }
})

const barActions = (pill) =>
  pill.locator("[data-action]:visible").evaluateAll((buttons) => buttons.map((button) => button.dataset.action))
const menuItems = (pill) => pill.locator("[data-item]").evaluateAll((items) => items.map((item) => item.dataset.item))

test("the prompt icon sits before Comments while there is feedback to copy", async () => {
  const browser = await chromium.launch()
  try {
    const { context, pill } = await open(browser, "", { threads: [{ ...THREADS[0], waiting: true }] })
    await pill.locator("[data-action=comments] .count").waitFor()
    assert.deepEqual(await barActions(pill), ["prompt", "comments", "share"])
    assert.equal(await pill.locator("[data-action=prompt]").textContent(), "")
    assert.equal(await pill.locator("[data-action=comments]").getAttribute("aria-label"), "Comments, 1")
    assert.equal(await pill.locator("[data-action=comments]").getAttribute("aria-pressed"), "false")
    await pill.getByRole("button", { name: "More", exact: true }).click()
    assert.deepEqual(await menuItems(pill), ["mark", "measure", "pins", "list", "copy", "open", "customize"])
    assert.equal(await pill.locator("[data-item=measure] kbd").textContent(), "S")
    await context.close()
  } finally {
    await browser.close()
  }
})

test("Share opens the review in Drop with its share dialog open, through the token", async () => {
  const browser = await chromium.launch()
  try {
    const { context, pill } = await open(browser)
    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      pill.getByRole("button", { name: "Share", exact: true }).click(),
    ])
    assert.equal(popup.url(), DROP + "/review/open?share=1#t")
    await context.close()
  } finally {
    await browser.close()
  }
})

test("Customize pill moves Share into the menu, and the layout stays after a reload", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    await pill.getByRole("button", { name: "More", exact: true }).click()
    await pill.locator("[data-item=customize]").click()
    await pill.locator('[data-check="share"]').uncheck()
    assert.deepEqual(await barActions(pill), ["comments"])
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("drop-review-pill-layout"))).bar, {
      share: false,
    })
    await page.reload()
    await pill.locator("[data-action=comments]").waitFor()
    assert.deepEqual(await barActions(pill), ["comments"])
  } finally {
    await browser.close()
  }
})

test("canceling a comment returns focus to More when Comments is in the menu", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    const more = pill.getByRole("button", { name: "More", exact: true })
    await more.click()
    await pill.locator("[data-item=customize]").click()
    await pill.locator('[data-check="comments"]').uncheck()
    await page.reload()
    await pickFromMenu(pill, "comments")
    await page.locator("drop-review .draw").waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => more.evaluate((button) => button.matches(":focus"))).toBe(true)
  } finally {
    await browser.close()
  }
})

test("folder navigation starts in More and pins the counter and both arrows together", async () => {
  const browser = await chromium.launch()
  try {
    // The first item is a document with no pull request, so it has no Approve.
    for (const [at, disabled, bar] of [
      [0, { prev: true, next: false }, ["prev", "next", "comments", "share"]],
      [2, { prev: false, next: true }, ["prev", "next", "approve", "comments", "share"]],
    ]) {
      const { context, pill } = await open(browser, "", {
        api: { "/api/review/folder": (route) => reply(route, { ...FOLDER(), at }) },
      })
      await pill.locator("[slot=folder]:not([hidden])").waitFor({ state: "attached" })
      assert.equal(await pill.locator("[slot=folder]").isVisible(), false)
      await pinAction(pill, "folder")
      await pill.locator("[slot=folder]").waitFor()
      assert.deepEqual(await barActions(pill), bar)
      assert.equal(await pill.locator("[data-action=prev]").isDisabled(), disabled.prev)
      assert.equal(await pill.locator("[data-action=next]").isDisabled(), disabled.next)
      await context.close()
    }
  } finally {
    await browser.close()
  }
})

test("Hide pins hides the comments' pins on the page and shows them again", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser)
    const pin = page.locator("drop-review .pin")
    const more = pill.getByRole("button", { name: "More", exact: true })
    await pin.waitFor()
    await more.click()
    assert.equal(await pill.locator("[data-item=pins]").getAttribute("aria-checked"), "false")
    await pill.locator("[data-item=pins]").click()
    await pin.waitFor({ state: "hidden" })
    assert.equal(await more.getAttribute("data-on"), "")
    await more.click()
    await expect.poll(() => pill.locator("[data-item=pins]").getAttribute("aria-checked")).toBe("true")
    await pill.locator("[data-item=pins]").click()
    await pin.waitFor()
    assert.equal(await more.getAttribute("data-on"), null)
  } finally {
    await browser.close()
  }
})

async function serveOpenPage(context) {
  await context.route(DROP + "/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/vue.js" || path === "/copy-page.js")
      return route.fulfill({ contentType: "text/javascript", body: path === "/vue.js" ? vue : copyPage })
    if (path === "/api/review/open") {
      const { token, doc, path, comment, prompt } = route.request().postDataJSON()
      const query = reviewQuery(SITE, new URL(SITE + (path ?? "/")))
      if (comment) query.set("comment", String(comment))
      const search = query.size ? `?${query}` : ""
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(
          doc
            ? { to: "/drops/document" }
            : {
                to: `/drops/${token}${search}`,
                link: `${DROP}/d/${token}/review${search}`,
                prompt: prompt && (comment ? "Answer only comment #" + comment : "All comments"),
              },
        ),
      })
    }
    if (path !== "/review/open") return route.fallback()
    return route.fulfill({
      contentType: "text/html",
      body: `<div id="app"></div><script type="importmap">{"imports":{"vue":"/vue.js"}}</script>
        <script type="module">
          import * as Vue from "vue"
          import CopyPage from "/copy-page.js"
          Object.assign(window, Vue)
          window.useSeoMeta = () => {}
          window.useRoute = () => ({ query: Object.fromEntries(new URLSearchParams(location.search)), get hash() { return decodeURIComponent(location.hash) } })
          window.useMe = async () => ({ data: Vue.ref({ name: "Ada" }) })
          window.useMounted = () => { const ready = Vue.ref(false); Vue.onMounted(() => ready.value = true); return ready }
          window.openReview = body => fetch("/api/review/open", { method: "POST", body: JSON.stringify(body) }).then(r => r.json())
          window.navigateTo = to => location.replace(to)
          window.useTimeoutFn = (cb, ms) => { let id; return { start: () => { clearTimeout(id); id = setTimeout(cb, ms) }, stop: () => clearTimeout(id) } }
          window.errorText = error => error.message
          const app = Vue.createApp({ render: () => Vue.h(Vue.Suspense, null, { default: () => Vue.h(CopyPage) }) })
          app.component("UiButton", {
            props: ["label"],
            setup: (props, { attrs }) => () => Vue.h("button", attrs, props.label),
          })
          app.mount("#app")
        </script>`,
    })
  })
}

test("a comment without a screenshot offers its own link", { timeout: 20_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, pill } = await open(browser, "", {
      threads: [...THREADS, { ...THREADS[0], n: 7, element: null, body: "Wrong date", waiting: true }],
    })
    await serveOpenPage(context)
    await context.grantPermissions([], { origin: DROP })
    await pickFromMenu(pill, "list")
    await page.getByText("Wrong date").click()
    assert.equal(await page.getByRole("button", { name: "Copy full screenshot" }).count(), 0)
    const action = (name) => page.getByRole("button", { name }).click()
    const [copy] = await Promise.all([context.waitForEvent("page"), action("Copy comment link")])
    await copy.getByRole("button", { name: "Copy link" }).waitFor()
    assert.equal(await copy.locator("p").textContent(), DROP + "/d/t/review?comment=7")
    await copy.close()
    const thread = page.getByRole("dialog", { name: "Comment #7" })
    assert.equal(await thread.getByRole("button", { name: /Copy prompt/ }).count(), 0)
    const button = pill.getByRole("button", { name: /Copy prompt/ })
    assert.equal(await button.count(), 1)
    const [popup] = await Promise.all([context.waitForEvent("page"), button.click()])
    await popup.getByRole("button", { name: "Copy prompt" }).waitFor()
    assert.equal(await popup.locator("p").textContent(), "All comments")
    await popup.close()
    assert.equal(await thread.getByRole("button", { name: /Open comment/ }).count(), 0)
  } finally {
    await browser.close()
  }
})

test("Open in Drop opens reviews by token and documents by handle", async () => {
  const browser = await chromium.launch()
  try {
    const { context } = await open(browser)
    await serveOpenPage(context)
    for (const [hash, body, target] of [
      ["#t", { token: "t" }, "/drops/t"],
      ["#doc=" + encodeURIComponent("sealed/handle+="), { doc: "sealed/handle+=" }, "/drops/document"],
    ]) {
      const popup = await context.newPage()
      const request = popup.waitForRequest(DROP + "/api/review/open")
      await popup.goto(DROP + "/review/open" + hash)
      assert.deepEqual((await request).postDataJSON(), body)
      await popup.waitForURL(DROP + target)
      await popup.close()
    }
    await context.close()
  } finally {
    await browser.close()
  }
})

test("thread actions carry the current page, comment and individual replies to Drop", async () => {
  const browser = await chromium.launch()
  try {
    const reply = { id: "m+2", author: { name: "Ben" }, body: "Fixed", createdAt: 1, images: [] }
    const { context, page, pill } = await open(browser, "", { threads: [{ ...THREADS[0], replies: [reply] }] })
    await context.grantPermissions([], { origin: DROP })
    await serveOpenPage(context)
    const path = "/plans?billing=yearly&team=a%2Bb#compare"
    await page.goto(SITE + path)
    await pickFromMenu(pill, "list")
    const thread = page.getByRole("dialog", { name: "Comment #1" })
    const search = `?path=${encodeURIComponent(path)}&comment=1`
    for (const [name, suffix] of [
      ["Copy comment link", ""],
      ["Copy reply link", "&reply=m%2B2"],
    ]) {
      const [popup, request] = await Promise.all([
        context.waitForEvent("page"),
        context.waitForEvent("request", (req) => req.url() === DROP + "/api/review/open"),
        thread.getByRole("button", { name }).click(),
      ])
      assert.deepEqual(request.postDataJSON(), { token: "t", path, comment: 1 })
      await popup.getByRole("button", { name: "Copy link" }).waitFor()
      assert.equal(await popup.locator("p").textContent(), DROP + "/d/t/review" + search + suffix)
      await popup.close()
    }
  } finally {
    await browser.close()
  }
})

test("Open in Drop with ?share=1 sends the reviewer to the drop with ?share=1", async () => {
  const browser = await chromium.launch()
  try {
    const { context } = await open(browser)
    await serveOpenPage(context)
    const popup = await context.newPage()
    await popup.goto(DROP + "/review/open?share=1#t")
    await popup.waitForURL(DROP + "/drops/t?share=1")
    await context.close()
  } finally {
    await browser.close()
  }
})

test("Copy link copies the requested review while an earlier fallback window stays open", async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, pill } = await open(browser)
    await context.grantPermissions([], { origin: DROP })
    await serveOpenPage(context)
    const [first] = await Promise.all([context.waitForEvent("page"), pickFromMenu(pill, "copy")])
    await first.getByRole("button", { name: "Copy link", exact: true }).waitFor()
    assert.equal(await first.locator("p").textContent(), DROP + "/d/t/review")

    // Reconnect the same site to another review, leaving the first manual-copy fallback open.
    await page.evaluate((drop) => {
      sessionStorage.setItem(
        "drop-review:" + drop,
        JSON.stringify({ token: "second", expiresAt: Date.now() + 3600_000, name: "Ada" }),
      )
    }, DROP)
    await page.reload()
    await pickFromMenu(pill, "copy")
    const secondUrl = DROP + "/review/open?copy#second"
    await expect.poll(() => context.pages().some((popup) => popup.url() === secondUrl)).toBe(true)
    const second = context.pages().find((popup) => popup.url() === secondUrl)
    await second.getByRole("button", { name: "Copy link", exact: true }).waitFor()
    assert.equal(await second.locator("p").textContent(), DROP + "/d/second/review")

    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: DROP })
    await second.getByRole("button", { name: "Copy link", exact: true }).click()
    await second.getByRole("status").filter({ hasText: "Link copied" }).waitFor()
    assert.equal(await second.evaluate(() => navigator.clipboard.readText()), DROP + "/d/second/review")
    await second.waitForEvent("close")
    assert.equal(first.isClosed(), false)
    assert.equal(await first.locator("p").textContent(), DROP + "/d/t/review")
    await context.close()
  } finally {
    await browser.close()
  }
})

const reply = (route, body, status = 200) =>
  route.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(body) })
const FOLDER = () => ({
  folder: { title: "Launch", open: "f" },
  at: 1,
  items: [
    { title: "Plan", kind: "document", pr: false, approved: true, open: "h0" },
    { title: "Shop", kind: "site", pr: true, approved: false, open: "h1" },
    { title: "Checkout", kind: "site", pr: true, approved: false, open: "h2" },
  ],
  approval: null,
  canApprove: true,
})

test(
  "a review in a folder shows its place, steps with J and K, lists the items, and approves",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const approvals = []
      let fail = false
      const { context, page, pill } = await open(browser, "", {
        api: {
          "/api/review/folder": (route) => reply(route, FOLDER()),
          "/api/review/approval": async (route) => {
            const { approved } = route.request().postDataJSON()
            approvals.push(approved)
            await new Promise((done) => setTimeout(done, 300))
            if (fail) return reply(route, { message: "Drop is down." }, 500)
            return reply(route, { approval: approved ? { by: "Ada", at: 0 } : null })
          },
        },
      })
      await pinAction(pill, "folder")
      const slot = pill.locator("[slot=folder]")
      const spot = slot.locator("[data-act=items]")
      await slot.waitFor()
      assert.equal(await spot.textContent(), "2/ 3")
      assert.equal(await spot.getAttribute("aria-label"), "Launch, 2 of 3. Show the list")
      const [folderBox, reviewBox] = [await slot.boundingBox(), await pill.locator("[slot=review]").boundingBox()]
      assert.ok(folderBox.x < reviewBox.x, "the folder comes before the review's tools")

      // Approve turns green at once and stays so when Drop agrees; a failure puts it back.
      const approve = pill.locator("[data-action=approve]")
      await approve.click()
      assert.equal(await approve.getAttribute("aria-pressed"), "true")
      await expect.poll(() => approvals).toEqual([true])
      await expect.poll(() => approve.getAttribute("title")).toBe("Approved by Ada · undo (A)")
      fail = true
      await page.keyboard.press("a")
      await expect.poll(() => approve.getAttribute("aria-pressed")).toBe("false")
      await expect.poll(() => approve.getAttribute("aria-pressed")).toBe("true")
      assert.deepEqual(approvals, [true, false])
      await page.locator("drop-review").getByText("Drop is down.").waitFor()

      // [ opens the list on the current item, with a check on the approved ones; Escape closes it.
      await page.keyboard.press("[")
      const items = page.locator("drop-review #folder-items")
      await items.waitFor()
      assert.deepEqual(
        await items.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("aria-label"))),
        ["Plan, approved", "Shop, approved", "Checkout"],
      )
      assert.equal(await items.locator("a[aria-current=page]").textContent(), "2Shop")
      assert.equal(
        await items.locator("a[aria-current=page]").getAttribute("href"),
        null,
        "the review it's on links nowhere",
      )
      await items.locator("a[aria-current=page]").focus()
      await page.keyboard.press("Enter")
      assert.equal(await items.isVisible(), false, "Enter on it closes the list")
      assert.equal(await spot.evaluate((node) => node.getRootNode().activeElement === node), true)
      await page.keyboard.press("[")
      await items.waitFor()
      assert.equal(await spot.getAttribute("aria-expanded"), "true")
      await page.keyboard.press("Escape")
      assert.equal(await items.isVisible(), false)

      // J and K, on the page or in the toolbar, open the next and previous items through Drop, never their links.
      await page.mouse.click(600, 400)
      await page.keyboard.press("j")
      await page.waitForURL(DROP + "/review/open#doc=h2")
      await page.goBack()
      await slot.waitFor()
      await spot.focus()
      await page.keyboard.press("k")
      await page.waitForURL(DROP + "/review/open#doc=h0")
      await page.goBack()
      await spot.click()
      await items.getByRole("link", { name: "Checkout" }).click()
      await page.waitForURL(DROP + "/review/open#doc=h2")
      await context.close()
    } finally {
      await browser.close()
    }
  },
)

test("in Drop's review frame the pill and its comment list stay above the bar Drop says covers the frame", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, "", {
      frame: true,
      threads: [...THREADS, { ...THREADS[0], n: 2, body: "Second comment" }],
    })
    const hello = (bar) =>
      page.evaluate(
        ({ site, bar }) => {
          const frame = document.querySelector("iframe")
          Object.assign(frame.style, { width: "800px", height: "500px" })
          frame.contentWindow.postMessage({ __drop: true, type: "hello", bar }, site)
        },
        { site: SITE, bar },
      )
    const edges = (locator) =>
      locator.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return { top: Math.round(top), fromBottom: Math.round(innerHeight - bottom) }
      })
    await hello()
    await expect.poll(async () => (await edges(pill)).fromBottom).toBe(16)

    await hello(60)
    await expect.poll(async () => (await edges(pill)).fromBottom).toBe(68)
    await pickFromMenu(pill, "list")
    const list = page.frameLocator("iframe").getByRole("dialog", { name: "Comments on this page" })
    await list.getByText("Too tight").waitFor()
    assert.equal((await edges(list)).fromBottom, 500 - (await edges(pill)).top + 8, "the list sits on the lifted pill")

    await hello(0)
    await expect.poll(async () => (await edges(pill)).fromBottom).toBe(16)
  } finally {
    await browser.close()
  }
})

test("in Drop's review frame the composer and an open thread stay above the bar too", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, "", {
      frame: true,
      html: '<button id="low" style="position:fixed;left:20px;bottom:40px;width:120px;height:40px">Buy now</button>',
      threads: [{ ...THREADS[0], element: null, body: "Whole page" }],
    })
    await page.evaluate((site) => {
      const frame = document.querySelector("iframe")
      Object.assign(frame.style, { width: "360px", height: "500px" })
      frame.contentWindow.postMessage({ __drop: true, type: "hello", bar: 60 }, site)
    }, SITE)
    const bottom = (locator) => locator.evaluate((el) => Math.round(el.getBoundingClientRect().bottom))
    const top = (locator) => locator.evaluate((el) => Math.round(el.getBoundingClientRect().top))
    await expect.poll(() => bottom(pill)).toBe(432)

    const frame = page.frameLocator("iframe")
    await pickFromMenu(pill, "list")
    const thread = frame.locator("drop-review .thread")
    await thread.getByText("Whole page").waitFor()
    assert.ok((await bottom(thread)) <= (await top(pill)), "the thread ends above the lifted pill")
    await page.keyboard.press("Escape")

    await pill.getByRole("button", { name: /^Comments\b/ }).click()
    const low = await page.locator("iframe").boundingBox()
    await page.mouse.click(low.x + 60, low.y + 445)
    const composer = frame.locator("drop-review .pop")
    await composer.waitFor()
    assert.ok((await bottom(composer)) <= 440, "the composer ends above Drop's bar")
  } finally {
    await browser.close()
  }
})

test("the folder stays hidden outside a folder, while marking, and in Drop's own review frame", async () => {
  const browser = await chromium.launch()
  try {
    const asked = []
    const none = await open(browser, "", {
      api: { "/api/review/folder": (route) => (asked.push(1), reply(route, { folder: null })) },
    })
    await expect.poll(() => asked.length).toBe(1)
    await none.pill.getByRole("button", { name: /^Comments\b/ }).waitFor()
    assert.equal(await none.pill.locator("[slot=folder]").isVisible(), false)
    await none.page.keyboard.press("j")
    await none.page.waitForTimeout(200)
    assert.equal(none.page.url(), SITE + "/")
    await none.context.close()

    const marking = await open(browser, "", { api: { "/api/review/folder": (route) => reply(route, FOLDER()) } })
    await pinAction(marking.pill, "folder")
    await marking.pill.locator("[slot=folder]").waitFor()
    await pickFromMenu(marking.pill, "mark")
    await marking.page.keyboard.press("a")
    await marking.page.keyboard.press("[")
    await marking.page.waitForTimeout(200)
    assert.equal(await marking.pill.locator("[slot=folder]").isVisible(), false)
    assert.equal(await marking.page.locator("drop-review #folder-items").isVisible(), false)
    await marking.context.close()

    const framed = await open(browser, "", {
      frame: true,
      api: { "/api/review/folder": (route) => reply(route, FOLDER()) },
    })
    await pinAction(framed.pill, "folder")
    await framed.pill.locator("[slot=folder]").waitFor()
    await framed.page.evaluate((site) => {
      document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "hello" }, site)
    }, SITE)
    await framed.pill.locator("[slot=folder]").waitFor({ state: "hidden" })
    await framed.context.close()
  } finally {
    await browser.close()
  }
}, 30_000)

test("Drop's frame gets the element under a box it asks the script about, once it has said hello", async () => {
  const browser = await chromium.launch()
  try {
    const { page } = await open(browser, "", {
      frame: true,
      html: '<button id="buy" style="position:fixed;left:20px;top:60px;width:120px;height:40px">Buy now</button>',
    })
    await page.evaluate(() => {
      window.heard = []
      addEventListener("message", (e) => e.data?.type === "described" && window.heard.push(e.data))
    })
    const describe = (id, rect) =>
      page.evaluate(
        ([site, message]) =>
          document
            .querySelector("iframe")
            .contentWindow.postMessage({ __drop: true, type: "describe", ...message }, site),
        [SITE, { id, rect }],
      )
    const over = { left: 40, top: 70, right: 100, bottom: 90 }
    await describe(1, over)
    await page.waitForTimeout(300)
    assert.deepEqual(await page.evaluate(() => window.heard), [], "no answer before hello")

    await page.evaluate((site) => {
      document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "hello" }, site)
    }, SITE)
    await describe(2, over)
    await page.waitForFunction(() => window.heard.length)
    const [answer] = await page.evaluate(() => window.heard)
    assert.equal(answer.id, 2)
    assert.equal(answer.selector, "#buy")
    assert.match(answer.label, /Buy now/)
    // The box's top-left is 20px right and 10px down in a 120 x 40 button.
    assert.deepEqual(answer.spot, { x: 167, y: 250 })

    // The frame's own window is not Drop: its message gets no answer.
    await page.frames()[1].evaluate((rect) => postMessage({ __drop: true, type: "describe", id: 3, rect }, "*"), over)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => window.heard.length), 1)
  } finally {
    await browser.close()
  }
}, 30_000)

test("a tour link with a step starts the tour on the first step inside the preview", async () => {
  const browser = await chromium.launch()
  try {
    const key = crypto.randomUUID()
    const steps = [{ after: SITE + "/", before: "https://main.example/", title: "Step 0", target: "h1", alt: "Before" }]
    const { page } = await open(browser, "", {
      path: "/#drop-tour=" + key + "&step=0",
      api: { "/api/review/tour": (route) => route.fulfill({ headers: CORS, json: { steps } }) },
    })
    page.setDefaultTimeout(3000)
    const tour = page.locator("drop-review .tour")
    await tour.getByText("Step 0").waitFor()
    assert.ok(await tour.isVisible())
  } finally {
    await browser.close()
  }
}, 30_000)

test("a preview framed beside the doc runs the tour inside its frame", async () => {
  const browser = await chromium.launch()
  try {
    const key = crypto.randomUUID()
    const steps = [{ after: SITE + "/", before: "https://main.example/", title: "Step 0", target: "h1", alt: "Before" }]
    const { page } = await open(browser, "", {
      frame: true,
      path: "/#drop-tour=" + key + "&step=0",
      api: { "/api/review/tour": (route) => route.fulfill({ headers: CORS, json: { steps } }) },
    })
    page.setDefaultTimeout(3000)
    await page.frameLocator("iframe").locator("drop-review .tour").getByText("Step 0").waitFor()
  } finally {
    await browser.close()
  }
}, 30_000)

test("a preview without a tour link shows Start Tour only when Drop knows a tour for it", async () => {
  const browser = await chromium.launch()
  try {
    const steps = [{ after: SITE + "/", before: "https://main.example/", title: "Step 0", target: "h1", alt: "Before" }]
    let asked = 0
    const answer = (key) => (route) => {
      if (new URL(route.request().url()).searchParams.has("key"))
        return route.fulfill({ headers: CORS, json: { steps } })
      asked++
      return route.fulfill({ headers: CORS, json: { key } })
    }
    const found = await open(browser, "", { api: { "/api/review/tour": answer("sealed-key") } })
    found.page.setDefaultTimeout(3000)
    const start = found.page.locator("drop-review drop-review-pill").getByRole("button", { name: "Start Tour" })
    await start.click()
    await found.page.locator("drop-review .tour").getByText("Step 0").waitFor()
    const none = await open(browser, "", { api: { "/api/review/tour": answer(null) } })
    await expect.poll(() => asked).toBe(2)
    await none.page.waitForTimeout(200)
    assert.equal(
      await none.page.locator("drop-review drop-review-pill").getByRole("button", { name: "Start Tour" }).count(),
      0,
    )
  } finally {
    await browser.close()
  }
}, 30_000)

test("the preview tour follows the live element, crosses pages and can be closed or restarted", async () => {
  const browser = await chromium.launch()
  try {
    const key = crypto.randomUUID()
    const image = await sharp({ create: { width: 640, height: 240, channels: 3, background: "#dedede" } })
      .png()
      .toBuffer()
    const steps = ["/", "/billing?plan=pro", "/billing?plan=pro"].map((path, i) => ({
      after: SITE + path,
      before: "https://main.example" + path,
      title: "Step " + i,
      target: i === 2 ? "#late" : "h1",
      alt: "Before",
    }))
    const { page } = await open(browser, "", {
      path: "/#drop-tour=" + key,
      api: {
        "/api/review/tour": (route) =>
          new URL(route.request().url()).searchParams.has("image")
            ? route.fulfill({ contentType: "image/png", headers: CORS, body: image })
            : route.fulfill({ headers: CORS, json: { steps } }),
      },
    })
    page.setDefaultTimeout(3000)
    const ui = page.locator("drop-review")
    const tour = ui.locator(".tour")
    await page.emulateMedia({ colorScheme: "dark" })
    const start = ui.locator("drop-review-pill").getByRole("button", { name: "Start Tour" })
    await start.click()
    await tour.locator("img").waitFor()
    assert.equal(await tour.locator("strong").innerText(), "Step 0")
    await tour.getByRole("button", { name: "Comment", exact: true }).locator("svg").waitFor()
    const preview = tour.getByRole("button", { name: "Zoom in on before screenshot" })
    const zoom = ui.getByRole("dialog", { name: "Before" })
    await preview.click()
    await zoom.locator("img").waitFor()
    await expect.poll(async () => (await zoom.locator("img").boundingBox()).width).toBeGreaterThan(400)
    await page.keyboard.press("Escape")
    await zoom.waitFor({ state: "hidden" })
    assert.equal(await tour.locator("strong").innerText(), "Step 0")
    const nav = tour.getByRole("navigation")
    assert.equal(await nav.evaluate((el) => getComputedStyle(el).filter), "none")
    assert.equal(
      await nav.evaluate((el) => getComputedStyle(el).color),
      await tour.locator(".card").evaluate((el) => getComputedStyle(el).color),
    )
    await page.locator("#site-dialog").evaluate((dialog) => dialog.showModal())
    await page.keyboard.press("Escape")
    await page.locator("#site-dialog").waitFor({ state: "hidden" })
    assert.ok(await tour.isVisible())
    await pickFromMenu(ui, "list")
    await ui.locator(".thread").waitFor()
    assert.ok(await tour.isHidden())
    await page.keyboard.press("Escape")
    const resume = ui.getByRole("button", { name: "Resume Tour" })
    await resume.click()
    await tour.locator("img").waitFor()
    await page.keyboard.press("s")
    await ui.locator(".gauge").waitFor()
    assert.ok(await tour.isHidden())
    await resume.click()
    await tour.locator("img").waitFor()
    assert.ok(await ui.locator(".gauge").isHidden())
    const heading = await page.locator("h1").boundingBox()
    assert.ok((await tour.boundingBox()).y > heading.y + heading.height)
    await ui.locator(".tour-pin").click()
    assert.ok(await tour.isHidden())
    await ui.locator(".tour-pin").click()
    await tour.getByLabel("Next").click()
    await tour.getByText("Step 1").waitFor()
    assert.equal(new URL(page.url()).search, "?plan=pro")
    await tour.getByLabel("Next").click()
    await tour.getByText("Element not visible", { exact: false }).waitFor()
    assert.deepEqual(await nav.getByRole("button").evaluateAll((buttons) => buttons.map((b) => b.ariaLabel)), ["Back"])
    await page.evaluate(() => {
      document.querySelector("h1").id = "late"
    })
    await ui.locator(".tour-ring").waitFor()
    await ui.locator(".tour-pin").click()
    await page.locator("#late").evaluate((el) => {
      el.style.cssText = "position:fixed;top:0;height:150vh;margin:0"
    })
    await expect
      .poll(async () => (await ui.locator(".tour-ring").boundingBox()).height)
      .toBeGreaterThan(page.viewportSize().height)
    await ui.locator(".tour-pin").click()
    await tour.getByText("Step 2").waitFor()
    await tour.locator("img").waitFor()
    await page.locator("#late").evaluate((el) => {
      el.style.width = "100vw"
    })
    await expect.poll(async () => (await tour.boundingBox()).height).toBeGreaterThan(180)
    await ui.locator(".tour-pin").click()
    await page.locator("#late").evaluate((el) => {
      el.removeAttribute("style")
      el.removeAttribute("id")
    })
    await tour.getByText("Element not visible", { exact: false }).waitFor()
    await tour.getByLabel("Back").click()
    await ui.getByRole("button", { name: "General comment" }).click()
    await ui.getByPlaceholder("Comment on the whole page").waitFor()
    await page.keyboard.press("Escape")
    await ui.getByRole("button", { name: "Resume Tour" }).click()
    await tour.getByText("Step 1").waitFor()
    await page.keyboard.press("Escape")
    assert.ok(await tour.isHidden())
    assert.ok(await ui.locator(".tour-pin").isHidden())
    await start.click()
    await tour.getByText("Step 0").waitFor()
    await page.setViewportSize({ width: 320, height: 560 })
    await tour.locator("img").waitFor()
    await expect
      .poll(async () => {
        const card = await tour.boundingBox()
        return card.x >= 0 && card.x + card.width <= 320
      })
      .toBe(true)
    await tour.getByLabel("Close tour").click()
    assert.ok(await tour.isHidden())
  } finally {
    await browser.close()
  }
}, 30_000)

test("a tour keeps the redirected path and the page's filter when a base element is present", async () => {
  const browser = await chromium.launch()
  try {
    const key = crypto.randomUUID()
    const plan = { after: SITE + "/billing", title: "Plan", target: "h1", before: "https://main.example/billing" }
    const steps = [
      plan,
      { ...plan, title: "Price" },
      { ...plan, title: "History", after: SITE + "/billing?tab=history" },
    ]
    const { page, pill } = await open(browser, "", {
      path: "/billing/?plan=pro#drop-tour=" + key,
      html: '<base href="/app/">',
      api: {
        "/api/review/tour": (route) =>
          new URL(route.request().url()).searchParams.has("image")
            ? route.fulfill({ status: 404, headers: CORS })
            : route.fulfill({ headers: CORS, json: { steps } }),
      },
    })
    const tour = page.locator("drop-review .tour")
    await pill.getByRole("button", { name: "Start Tour" }).click()
    await tour.getByText("Plan").waitFor()
    assert.equal(new URL(page.url()).search, "?plan=pro")
    await page.evaluate(() => {
      history.replaceState(null, "", "/billing/?plan=free" + location.hash)
      document.querySelector("h1").textContent = "Free"
    })
    await page.keyboard.press("s")
    await pill.getByRole("button", { name: "Resume Tour" }).click()
    await tour.getByText("Plan").waitFor()
    await tour.getByLabel("Next").click()
    await tour.getByText("Price").waitFor()
    assert.equal(await page.locator("h1").innerText(), "Free")
    await page.keyboard.press("Escape")
    assert.equal(page.url(), SITE + "/billing/?plan=free#drop-tour=" + key)
    await pill.getByRole("button", { name: "Start Tour" }).click()
    await tour.getByLabel("Next").click()
    await tour.getByText("Price").waitFor()
    await tour.getByLabel("Next").click()
    await tour.getByText("History").waitFor()
    assert.equal(new URL(page.url()).search, "?tab=history")
    await tour.getByLabel("Close tour").click()
    await pill.getByRole("button", { name: "Start Tour" }).click()
    await tour.getByText("Plan").waitFor()
    assert.equal(new URL(page.url()).search, "")
  } finally {
    await browser.close()
  }
}, 15_000)

test("a reply typed while the tour loads stays in the thread", async () => {
  const browser = await chromium.launch()
  try {
    const pending = Promise.withResolvers()
    const { page, pill } = await open(browser, "", {
      path: "/#drop-tour=" + crypto.randomUUID(),
      api: { "/api/review/tour": (route) => pending.resolve(route) },
    })
    const ui = page.locator("drop-review")
    await pickFromMenu(pill, "list")
    const reply = ui.locator(".thread textarea")
    await reply.waitFor()
    await pill.getByRole("button", { name: "Start Tour" }).click()
    const route = await pending.promise
    await reply.fill("Keep this reply")
    const steps = [{ after: SITE + "/", title: "Plan", target: "h1", before: "https://main.example/" }]
    await route.fulfill({ headers: CORS, json: { steps } })
    await ui.getByText("Finish your reply before starting the tour.").waitFor()
    assert.ok(await reply.isVisible())
    assert.equal(await reply.inputValue(), "Keep this reply")
    assert.ok(await ui.locator(".tour").isHidden())
  } finally {
    await browser.close()
  }
})

test("in Drop's review frame Copy prompt moves into More while Drop's bar shows the agent", async () => {
  const browser = await chromium.launch()
  try {
    const { page, pill } = await open(browser, "", { frame: true, threads: [{ ...THREADS[0], waiting: true }] })
    const hello = (agent) =>
      page.evaluate(
        ({ site, agent }) =>
          document
            .querySelector("iframe")
            .contentWindow.postMessage({ __drop: true, type: "hello", bar: 0, agent }, site),
        { site: SITE, agent },
      )
    await hello(false)
    await pill.locator("[data-action=comments] .count").waitFor()
    await expect.poll(() => barActions(pill)).toContain("prompt")
    await hello(true)
    await expect.poll(() => barActions(pill)).not.toContain("prompt")
    await pill.getByRole("button", { name: "More", exact: true }).click()
    assert.ok((await menuItems(pill)).includes("prompt"))
    await hello(false)
    await expect.poll(() => barActions(pill)).toContain("prompt")
  } finally {
    await browser.close()
  }
})
