import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createMoveTool, MOVE_CSS } from "movemode"
import { chromium } from "playwright"
import { expect, test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { parseFrameMessage } from "../../shared/frame-messages.ts"
import { injectRuntime } from "../../shared/plan-runtime.ts"

const screenshot = readFileSync(new URL(import.meta.resolve("modern-screenshot")), "utf8")

// A row of three 100 × 60 boxes 10px apart.
const PAGE = `<!doctype html><html><head><style>
body{margin:0;font:14px/20px sans-serif}
#row{display:flex;gap:10px;padding:10px}#row>div{width:100px;height:60px;background:#ddd}
</style></head><body>
<div id="row"><div id="a">A</div><div id="b">B</div><div id="c">C</div></div>
</body></html>`
const MOVE = { type: "tool", tool: "move", move: { code: createMoveTool.toString(), css: MOVE_CSS } }
const A = { x: 60, y: 40 }
const C = { x: 280, y: 40 }

async function withFrame(run, authored = true, html = PAGE) {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 600 }, reducedMotion: "reduce" })
    const doc = injectRuntime(html, false, 0, authored)
    await context.route("**/*", (route) => {
      const { hostname, pathname } = new URL(route.request().url())
      if (hostname === "drop.test" && pathname === "/vendor/modern-screenshot/index.mjs")
        return route.fulfill({
          contentType: "text/javascript",
          headers: { "access-control-allow-origin": "*" },
          body: screenshot,
        })
      if (hostname !== "drop.test") return route.abort()
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<style>body{margin:0}iframe{border:0;width:100vw;height:600px;display:block}</style>
        <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${doc.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
        window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
      })
    })
    const page = await context.newPage()
    await page.goto("https://drop.test/")
    await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
    const frame = page.frames()[1]
    const heard = (type) => page.waitForFunction((t) => posts.findLast((m) => m.type === t), type, { timeout: 10_000 })
    await run({
      page,
      frame,
      heard,
      send: (message) => page.evaluate((m) => send(m), message),
      tool: async (tool) => {
        await page.evaluate((m) => send(m), tool === "move" ? MOVE : { type: "tool", tool })
        await page.waitForFunction((t) => posts.findLast((m) => m.type === "tool")?.tool === t, tool, { timeout: 5000 })
      },
      order: () => frame.evaluate(() => Array.from(document.querySelectorAll("#row > div"), (el) => el.id)),
      async drag(from, to) {
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await page.mouse.move(to.x, to.y, { steps: 8 })
        await page.mouse.up()
      },
    })
  } finally {
    await browser.close()
  }
}

test(
  "Move in a drop's frame: a drag becomes one comment with what changed and a before and after picture",
  { timeout: 60_000 },
  async () => {
    await withFrame(async ({ page, heard, send, tool, order, drag }) => {
      await tool("move")
      await drag(A, { x: C.x + 30, y: C.y })
      assert.deepEqual(await order(), ["b", "c", "a"])
      const moves = (state) =>
        page.waitForFunction(
          ([undo, redo]) => {
            const last = posts.findLast((m) => m.type === "moves")
            return last?.undo === undo && last.redo === redo
          },
          state,
          { timeout: 5000 },
        )
      await moves([true, false])

      await send({ type: "move", do: "undo" })
      await moves([false, true])
      assert.deepEqual(await order(), ["a", "b", "c"])
      await send({ type: "move", do: "redo" })
      await moves([true, false])
      assert.deepEqual(await order(), ["b", "c", "a"])

      await send({ type: "move", do: "done" })
      await heard("area-shot")
      const { area, picture } = await page.evaluate(async () => {
        const area = posts.find((m) => m.type === "area")
        const shot = posts.find((m) => m.type === "area-shot")
        const bitmap = shot.image && (await createImageBitmap(shot.image))
        const canvas = new OffscreenCanvas(bitmap?.width ?? 1, bitmap?.height ?? 1)
        const paint = canvas.getContext("2d")
        if (bitmap) paint.drawImage(bitmap, 0, 0)
        const { data } = paint.getImageData(0, 0, canvas.width, canvas.height)
        // The page is grey on white, so blue is the marks alone.
        const marked = [0, 0]
        for (let i = 0; i < data.length; i += 4)
          if (data[i] < 110 && data[i + 2] > 200) marked[i / 4 < (canvas.width * canvas.height) / 2 ? 0 : 1]++
        return {
          area,
          picture: bitmap && {
            shot: shot.shot,
            type: shot.image.type,
            wide: bitmap.width,
            tall: bitmap.height,
            marked,
          },
        }
      })
      assert.ok(parseFrameMessage(area), "the viewer takes the message")
      assert.equal(area.changes.length, 1)
      const [change] = area.changes
      assert.equal(area.selector, change.target.selector)
      assert.deepEqual([change.move.from.index, change.move.to.index, change.move.to.of], [1, 3, 3])
      assert.deepEqual(change.box, {
        before: { x: 10, y: 10, w: 100, h: 60 },
        after: { x: 230, y: 10, w: 100, h: 60 },
      })
      // Both states of the same cut in one picture, stacked: the cut is wider than tall.
      assert.equal(picture.shot, area.shot)
      assert.match(picture.type, /^image\/(webp|jpeg)$/)
      assert.ok(picture.tall > picture.wide, `${picture.wide} × ${picture.tall}`)
      // Before has the box and its number; After adds a dashed box where it came from.
      assert.ok(picture.marked[0] > 400, `Before is marked: ${picture.marked}`)
      assert.ok(picture.marked[1] > picture.marked[0] + 100, `After shows where it came from: ${picture.marked}`)

      // The page stays as arranged for the comment and after it, and goes back when the viewer says so.
      await tool("browse")
      assert.deepEqual(await order(), ["b", "c", "a"])
      await send({ type: "move", do: "reset" })
      await expect.poll(order).toEqual(["a", "b", "c"])
    })
  },
)

// Boxes with no id, so a comment names each by its place, and a page that reacts to its own buttons.
const LIVE = `<!doctype html><html><head><style>
body{margin:0;font:14px/20px sans-serif}
#row{display:flex;gap:10px;padding:10px}#row>div{width:100px;height:60px;background:#ddd}
#menu{height:40px}input{display:block;margin:10px}
</style></head><body>
<div id="row"><div>A</div><div>B</div><div>C</div></div>
<button id="open">Open</button><button id="drop">Remove A</button><div id="menu" style="display:none">Menu</div><input>
<script>
const menu = document.querySelector("#menu"), a = document.querySelector("#row > div")
document.querySelector("#open").onclick = () => (menu.style.display = menu.style.display ? "" : "none")
document.querySelector("#drop").onclick = () => a.remove()
</script></body></html>`
const words = (frame) =>
  frame.evaluate(() => Array.from(document.querySelectorAll("#row > div"), (el) => el.textContent).join(""))

test("the page keeps the edits after Move and works as usual, until Reset", { timeout: 60_000 }, async () => {
  await withFrame(
    async ({ page, frame, heard, send, tool, drag }) => {
      await tool("move")
      await drag(A, { x: C.x + 30, y: C.y })
      // Escape with nothing picked asks to put the tool down, as Close does.
      await page.keyboard.press("Escape")
      await page.keyboard.press("Escape")
      await page.waitForFunction(() => posts.some((m) => m.type === "key" && m.key === "Escape"))
      await tool("browse")
      assert.equal(await words(frame), "BCA")
      const last = await page.evaluate(() => posts.findLast((m) => m.type === "moves"))
      assert.ok(parseFrameMessage(last), "the viewer takes the message")
      assert.equal(last.undo, true)

      await frame.getByRole("button", { name: "Open" }).click()
      await frame.getByRole("textbox").fill("hello")
      assert.equal(await frame.locator("#menu").isVisible(), true)

      // Back in the tool, the kept edit is one step to undo and part of the next comment.
      await tool("move")
      await send({ type: "move", do: "undo" })
      await expect.poll(() => words(frame)).toBe("ABC")
      await send({ type: "move", do: "redo" })
      await expect.poll(() => words(frame)).toBe("BCA")
      await page.mouse.click(A.x, A.y)
      await page.keyboard.press("Backspace")
      await send({ type: "move", do: "done" })
      await heard("area-shot")
      const { area, image } = await page.evaluate(() => ({
        area: posts.findLast((m) => m.type === "area"),
        image: Boolean(posts.findLast((m) => m.type === "area-shot").image),
      }))
      assert.ok(image)
      assert.deepEqual(
        area.changes.map((change) => [change.target.text, Boolean(change.move), Boolean(change.removed)]),
        [
          ["A", true, false],
          ["B", false, true],
        ],
      )
      await tool("browse")
      assert.equal(await words(frame), "BCA")

      await send({ type: "move", do: "reset" })
      await expect.poll(() => words(frame)).toBe("ABC")
      assert.equal(await frame.getByText("B", { exact: true }).isVisible(), true)
      // Reset takes back the edits alone: what the reader did on the page stays.
      assert.equal(await frame.getByRole("textbox").inputValue(), "hello")
      assert.equal(await frame.locator("#menu").isVisible(), true)
      await page.waitForFunction(() => posts.findLast((m) => m.type === "moves").undo === false)
    },
    true,
    LIVE,
  )
})

test("an edited element the page removes is left out of the comment", { timeout: 60_000 }, async () => {
  await withFrame(
    async ({ page, frame, heard, send, tool, drag }) => {
      await tool("move")
      await drag(A, { x: C.x + 30, y: C.y })
      await page.mouse.click(A.x, A.y)
      await page.keyboard.press("Backspace")
      await tool("browse")
      await frame.getByRole("button", { name: "Remove A" }).click()
      await tool("move")
      await send({ type: "move", do: "done" })
      await heard("area-shot")
      const changes = await page.evaluate(() => posts.findLast((m) => m.type === "area").changes)
      assert.deepEqual(
        changes.map((change) => change.target.text),
        ["B"],
      )
      await tool("browse")
      await send({ type: "move", do: "reset" })
      await expect.poll(() => words(frame)).toBe("BC")
    },
    true,
    LIVE,
  )
})

test("comments point at the published page while the edits show", { timeout: 60_000 }, async () => {
  await withFrame(
    async ({ page, frame, heard, send, tool, drag }) => {
      const marker = { kind: "area", ox: 0, oy: 0, ow: 1000, oh: 1000, quote: null, resolved: false, author: "Ada" }
      const onB = { ...marker, id: "b", n: 1, selector: "#row > div:nth-of-type(2)", label: 'div "B"' }
      await send({ type: "view", pins: true, only: [] })
      await send({ type: "markers", markers: [onB] })
      const pin = () =>
        frame.evaluate(() => {
          const pin = document
            .querySelector("drop-comments")
            .shadowRoot.querySelector('[data-slot="comment-mark-pin"][data-id="b"]')
          return pin && Math.round(pin.getBoundingClientRect().left)
        })
      await expect.poll(pin).toBeGreaterThan(0)
      const before = await pin()
      await tool("move")
      await drag(A, { x: C.x + 30, y: C.y })
      await tool("browse")
      assert.equal(await words(frame), "BCA")
      // B moved one place to the left, and its pin went along.
      await expect.poll(pin).toBe(before - 110)

      // The box in the middle is C now, and the third on the published page.
      await tool("comment")
      await drag({ x: 140, y: 30 }, { x: 200, y: 50 })
      await heard("area")
      const area = await page.evaluate(() => posts.findLast((m) => m.type === "area"))
      assert.equal(area.label, 'div "C"')
      assert.equal(area.selector, "#row > div:nth-of-type(3)")

      await tool("browse")
      await send({ type: "move", do: "reset" })
      await expect.poll(pin).toBe(before)

      // A's published position now holds B. Removing A must leave its pin unplaced.
      await tool("move")
      await drag(A, { x: C.x + 30, y: C.y })
      await tool("browse")
      await frame.getByRole("button", { name: "Remove A" }).click()
      await tool("move")
      await tool("browse")
      const onA = { ...marker, id: "a", n: 2, selector: "#row > div:nth-of-type(1)", label: 'div "A"' }
      await send({ type: "markers", markers: [onA, onB] })
      await expect.poll(() => page.evaluate(() => posts.findLast((m) => m.type === "unplaced")?.ids)).toEqual(["a"])
      await send({ type: "move", do: "reset" })
      await send({ type: "markers", markers: [onB] })
      await expect.poll(() => page.evaluate(() => posts.findLast((m) => m.type === "unplaced")?.ids)).toEqual([])
      await send({ type: "markers", markers: [onA, onB] })
      await expect.poll(() => page.evaluate(() => posts.findLast((m) => m.type === "unplaced")?.ids)).toEqual(["a"])
      await expect.poll(pin).toBe(before - 110)
    },
    true,
    LIVE,
  )
})

test("a click before the Move tool arrives doesn't reach the page", { timeout: 60_000 }, async () => {
  await withFrame(async ({ page, send, tool, order, drag }) => {
    const frame = page.frames()[1]
    const clicks = () => frame.evaluate(() => window.clicks ?? 0)
    await frame.evaluate(() => document.querySelector("#a").addEventListener("click", () => (window.clicks = 1)))
    await send({ type: "tool", tool: "move" })
    await frame.waitForFunction(() => {
      const cover = document.querySelector("drop-comments").shadowRoot.elementFromPoint(60, 40)
      return cover && getComputedStyle(cover).cursor === "progress"
    })
    await page.mouse.click(A.x, A.y)
    assert.equal(await clicks(), 0)

    // Leaving before the tool arrives gives the page back.
    await tool("browse")
    await page.mouse.click(A.x, A.y)
    assert.equal(await clicks(), 1)

    await send({ type: "tool", tool: "move" })
    await tool("move")
    const covers = () =>
      document.querySelector("drop-comments").shadowRoot.querySelectorAll('[style*="progress"]').length
    assert.equal(await frame.evaluate(covers), 0)
    await drag(A, { x: C.x + 30, y: C.y })
    assert.deepEqual(await order(), ["b", "c", "a"])
  })
})

test("a document Drop wrote itself has no Move", { timeout: 60_000 }, async () => {
  await withFrame(async ({ page, tool, order, drag }) => {
    await page.evaluate((m) => send(m), MOVE)
    await tool("measure")
    assert.ok(!(await page.evaluate(() => posts.some((m) => m.type === "tool" && m.tool === "move"))))
    await tool("browse")
    await drag(A, { x: C.x + 30, y: C.y })
    assert.deepEqual(await order(), ["a", "b", "c"])
  }, false)
})
