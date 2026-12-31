import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { loadPicker } from "../../shared/plan-runtime.ts"

await loadPicker()

const PAGE = `<!doctype html><html><head><style>body { margin: 0; padding: 40px }</style></head><body>
  <p>A page to read</p><a href="#top">A link</a><input aria-label="Field"><button>Own menu</button>
  <script>window.kept = [];
    document.querySelector("button").addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("contextmenu", (e) => setTimeout(() => kept.push(!e.defaultPrevented)));
  </script></body></html>`

test("a right click opens Drop's menu only where the browser's own is of no use", async () => {
  await using browser = await chromium.launch()
  const escaped = planDocument("html", PAGE).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const page = await browser.newPage()
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "drop.test"
      ? route.fulfill({
          contentType: "text/html",
          body: `<iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}" style="width:800px;height:500px"></iframe>
            <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) posts.push(e.data) })</script>`,
        })
      : route.abort(),
  )
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  const frame = page.frames()[1]
  const press = async (target) => {
    const before = await frame.evaluate(() => kept.length)
    await target.click({ button: "right" })
    await frame.waitForFunction((n) => kept.length > n, before)
    await page.waitForTimeout(50)
    const menus = await page.evaluate(() => window.posts.filter((m) => m.type === "menu").length)
    await page.evaluate(() => (window.posts = []))
    return { menus, kept: await frame.evaluate(() => kept.at(-1)) }
  }
  const text = frame.getByText("A page to read")
  assert.deepEqual(await press(text), { menus: 0, kept: true }, "Drop hasn't asked for the click")

  await page.evaluate(() =>
    document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "menu", on: true }, "*"),
  )
  assert.deepEqual(await press(text), { menus: 1, kept: false }, "on the text")
  assert.deepEqual(await press(frame.getByRole("link")), { menus: 0, kept: true }, "on a link")
  assert.deepEqual(await press(frame.getByRole("textbox")), { menus: 0, kept: true }, "in a field")
  assert.deepEqual(await press(frame.getByRole("button")), { menus: 0, kept: false }, "where the page has its own")

  await text.dblclick()
  const beforeKeyboard = await frame.evaluate(() => kept.length)
  assert.equal(
    await text.evaluate((el) => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))),
    true,
    "a keyboard menu after selecting text stays native",
  )
  await frame.waitForFunction((n) => kept.length > n, beforeKeyboard)
  assert.deepEqual(await press(text), { menus: 0, kept: true }, "on selected text")

  await frame.evaluate(() => {
    getSelection().removeAllRanges()
    // What a Mac does: the press selects the word before the event.
    addEventListener(
      "mousedown",
      (e) => e.button === 2 && getSelection().selectAllChildren(document.querySelector("p")),
    )
  })
  assert.deepEqual(await press(text), { menus: 1, kept: false }, "when the press itself selected the word")
  assert.equal(await frame.evaluate(() => getSelection().isCollapsed), true, "and that word is let go")
}, 30_000)
