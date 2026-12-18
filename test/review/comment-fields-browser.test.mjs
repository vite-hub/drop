import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"

const SITE = "https://site.test"
const DROP = "https://drop.test"

const html = `<!doctype html><html><head>
  <meta name="vitehub:build" content='{"repository":"acme/site","commit":"${"a".repeat(40)}"}'>
</head><body style="margin:0;padding:40px;font:16px sans-serif">
  <h1 id="price">Pro costs 12 € a month</h1>
  <script src="${DROP}/review.js" defer></script>
</body></html>`

const SCREENSHOT = `export async function createContext() { return {}; }
export async function domToCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 900; canvas.height = 600;
  canvas.getContext("2d").fillRect(0, 0, 10, 10);
  return canvas;
}`

const CORS = {
  "access-control-allow-origin": SITE,
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH",
}
const json = (route, body) =>
  route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify(body) })

const schema = {
  type: "object",
  required: ["importance"],
  properties: {
    importance: { type: "integer", title: "Importance", minimum: 1, maximum: 5 },
    area: { type: "string", title: "Area", enum: ["Checkout", "Pricing"] },
    customer: { type: "string", title: "Customer" },
    blocking: { type: "boolean", title: "Blocking" },
    seats: { type: "number", title: "Seats" },
  },
}

async function open(browser, fields) {
  const posts = []
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } })
  await context.addInitScript((drop) => {
    const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
    Element.prototype.attachShadow = function (init) {
      return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
    }
    sessionStorage.setItem(
      "drop-review:" + drop,
      JSON.stringify({ token: "t", expiresAt: Date.now() + 3600_000, name: "Ada" }),
    )
  }, DROP)
  await context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === SITE) return route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SCREENSHOT,
      })
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname === "/api/review/presence")
      return route.fulfill({ status: 404, contentType: "application/json", headers: CORS, body: "{}" })
    if (url.pathname === "/api/review/fields") return json(route, { schema: fields })
    if (request.method() === "POST") {
      const body = request.postDataBuffer().toString("utf8")
      const data = JSON.parse(body.match(/\{"body".*?\}(?=\r\n)/)[0])
      posts.push({ data, files: Array.from(body.matchAll(/; name="(\w+)"; filename=/g), (match) => match[1]) })
      const n = posts.length
      return json(route, {
        n,
        thread: {
          n,
          body: data.body,
          fields: data.fields,
          author: { name: "Ada", image: null },
          createdAt: Date.now(),
          resolved: false,
          mine: true,
          canResolve: true,
          page: data.page,
          element: { selector: data.selector, label: data.label },
          spot: data.spot,
          box: { ox: data.ox, oy: data.oy, ow: data.ow, oh: data.oh },
          screenshot: null,
          images: [],
          replies: [],
        },
      })
    }
    return json(route, { threads: [] })
  })
  const page = await context.newPage()
  const loaded = page.waitForResponse(DROP + "/api/review/fields")
  await page.goto(SITE + "/pricing")
  await loaded
  const ui = page.locator("drop-review")
  await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  return { posts, page, ui }
}

async function sent(page, posts, count) {
  while (posts.length < count) await page.waitForTimeout(10)
  return posts[count - 1]
}

test("a site with fields asks for them under the note and sends them with the comment", async () => {
  const browser = await chromium.launch()
  try {
    const { posts, page, ui } = await open(browser, schema)
    await page.mouse.click(120, 60)
    await ui.getByRole("textbox", { name: "Comment" }).fill("The price is wrong")
    const send = ui.getByRole("button", { name: "Send" })
    assert.equal(await send.isDisabled(), true, "a required field is empty")
    await ui.getByRole("textbox", { name: "Comment" }).press("Enter")
    await ui.getByText("Fill in Importance.").waitFor()
    assert.equal(posts.length, 0)

    const importance = ui.getByRole("group", { name: "Importance" })
    assert.deepEqual(await importance.getByRole("button").allTextContents(), ["1", "2", "3", "4", "5"])
    await importance.getByRole("button", { name: "4" }).click()
    assert.equal(await importance.getByRole("button", { name: "4" }).getAttribute("aria-pressed"), "true")
    assert.equal(await send.isDisabled(), false)
    const area = ui.getByRole("combobox", { name: "Area" })
    assert.deepEqual(await area.locator("option").allTextContents(), ["Auto", "Checkout", "Pricing"])
    await area.selectOption("Pricing")
    await ui.getByRole("textbox", { name: "Customer" }).fill("Acme")
    await ui.getByRole("checkbox", { name: "Blocking" }).check()
    await ui.getByRole("spinbutton", { name: "Seats" }).fill("12")
    await send.click()

    const post = await sent(page, posts, 1)
    assert.deepEqual(post.data.fields, { importance: 4, area: "Pricing", customer: "Acme", blocking: true, seats: 12 })
    assert.deepEqual(post.data.environment.viewport, { width: 900, height: 600 })
    assert.match(post.data.environment.userAgent, /Chrome/)
    assert.match(post.data.environment.buildMeta, /acme\/site/)
    assert.deepEqual(post.files, ["screenshot"], "a pin has no marked copy")

    await ui.getByRole("button", { name: /^Comment #1 by / }).click()
    const chips = ui.locator(".thread .chips span")
    assert.deepEqual(await chips.allTextContents(), [
      "Importance 4",
      "Area Pricing",
      "Customer Acme",
      "Blocking Yes",
      "Seats 12",
    ])
    await ui.getByRole("textbox", { name: "Reply" }).waitFor()
    assert.equal(await ui.locator(".thread .extra").count(), 0, "a reply has no fields")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a site without fields gets the composer as it was", async () => {
  const browser = await chromium.launch()
  try {
    const { posts, page, ui } = await open(browser, null)
    await page.mouse.click(120, 60)
    await ui.getByRole("textbox", { name: "Comment" }).fill("The price is wrong")
    assert.equal(await ui.locator(".extra").count(), 0)
    await ui.getByRole("button", { name: "Send" }).click()
    const post = await sent(page, posts, 1)
    assert.equal(post.data.fields, undefined)
  } finally {
    await browser.close()
  }
}, 30_000)

test("a box uploads its screenshot and a copy with the box drawn on it", async () => {
  const browser = await chromium.launch()
  try {
    const { posts, page, ui } = await open(browser, null)
    await page.mouse.move(100, 200)
    await page.mouse.down()
    await page.mouse.move(400, 380, { steps: 5 })
    await page.mouse.up()
    await ui.getByRole("textbox", { name: "Comment" }).fill("This block is empty")
    await ui.getByRole("button", { name: "Send" }).click()
    const post = await sent(page, posts, 1)
    assert.deepEqual(post.files, ["screenshot", "marked"])
  } finally {
    await browser.close()
  }
}, 30_000)
