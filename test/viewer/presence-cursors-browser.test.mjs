import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { parseFrameMessage } from "../../shared/frame-messages.ts"
import { injectRuntime } from "../../shared/plan-runtime.ts"

const html = `<!doctype html><html><head><style>body { margin: 0; font: 16px/1.5 sans-serif; }
  #box { margin: 100px 0 0 100px; width: 400px; height: 200px; background: #eee; }
  #tall { height: 2000px; }</style></head><body><div id="box">A box</div><div id="tall"></div></body></html>`

async function open(browser, { hosted = false } = {}) {
  const escaped = injectRuntime(html, false, 0, true).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === "app.test")
      return route.fulfill({ contentType: "text/html", body: injectRuntime(html, false, 0, true) })
    if (url.hostname !== "drop.test") return route.abort()
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:600px;display:block}</style>
        ${hosted ? '<iframe src="https://app.test/"></iframe>' : `<iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>`}
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
        window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  return { context, page, frame: page.frames()[1] }
}

const BEN = { key: "2", name: "Ben", color: "#E11D48", selector: "#box", x: 500, y: 500 }
const cursors = (frame) =>
  frame.evaluate(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".pc")].map((node) => {
      const at = new DOMMatrix(getComputedStyle(node).transform)
      return {
        name: node.textContent,
        x: at.m41,
        y: at.m42,
        off: node.classList.contains("off"),
        ink: node.style.getPropertyValue("--pc-ink"),
      }
    }),
  )

test(
  "frame input reports activity without sharing a cursor, including while a comment tool holds events",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const { context, page, frame } = await open(browser)
      // Input inside the frame does not reach the outer window's idle listeners.
      await page.evaluate(() => {
        window.outerInputs = 0
        for (const type of ["pointermove", "pointerdown", "keydown", "scroll"])
          addEventListener(type, () => window.outerInputs++)
      })
      await page.clock.install()
      await page.mouse.click(150, 150)
      await page.waitForFunction(() => posts.some((m) => m.type === "activity"), null, { timeout: 3000 })
      assert.deepEqual(parseFrameMessage({ __drop: true, type: "activity" }), { type: "activity" })

      // A burst of input sends only one message per second.
      for (let x = 160; x < 200; x += 5) await page.mouse.move(x, 150)
      assert.equal(await page.evaluate(() => posts.filter((m) => m.type === "activity").length), 1)

      for (const input of [
        // An animated ArrowDown scroll can send activity during the next clock advance and throttle that input.
        () => page.keyboard.press("Shift"),
        () => frame.evaluate(() => scrollTo(0, 100)),
        () => page.mouse.click(200, 150),
        () => frame.evaluate(() => document.body.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }))),
      ]) {
        await page.clock.fastForward(1100)
        const before = await page.evaluate(() => posts.filter((m) => m.type === "activity").length)
        await input()
        await page.waitForFunction((n) => posts.filter((m) => m.type === "activity").length > n, before)
      }
      assert.equal(await page.evaluate(() => window.outerInputs), 0)
      assert.equal(await page.evaluate(() => posts.filter((m) => m.type === "pointer").length), 0)

      await page.evaluate(() => send({ type: "tool", tool: "comment" }))
      await page.waitForFunction(() => posts.some((m) => m.type === "tool" && m.tool === "comment"))
      await page.clock.fastForward(1100)
      const before = await page.evaluate(() => posts.filter((m) => m.type === "activity").length)
      await page.mouse.move(220, 160)
      await page.waitForFunction((n) => posts.filter((m) => m.type === "activity").length > n, before)
      await context.close()
    } finally {
      await browser.close()
    }
  },
)

test(
  "a doc's frame draws the others' cursors on their elements, and shares the reader's only when asked",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const { context, page, frame } = await open(browser)

      // Alone, the reader's pointer stays in the frame.
      await page.mouse.move(150, 150)
      await page.waitForTimeout(150)
      assert.equal(await page.evaluate(() => posts.filter((m) => m.type === "pointer").length), 0)

      // Ben is in the middle of the box: (100 + 200, 100 + 100).
      await page.evaluate((ben) => send({ type: "cursors", cursors: [ben], share: true }), BEN)
      await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".pc"))
      await page.waitForTimeout(250)
      const [ben] = await cursors(frame)
      assert.equal(ben.name, "Ben")
      assert.ok(
        Math.abs(ben.x - 300) < 2 && Math.abs(ben.y - 200) < 2,
        `Ben's cursor at the box's middle, got ${ben.x},${ben.y}`,
      )
      assert.equal(ben.off, false)
      assert.equal(ben.ink, "#fff", "white reads better on rose")

      // Now the reader's pointer goes up, as the box and the spot in it, and Drop's parser takes it.
      await page.mouse.move(200, 150)
      const pointer = await page.waitForFunction(() => posts.findLast((m) => m.type === "pointer" && m.at), null, {
        timeout: 3000,
      })
      const message = await pointer.jsonValue()
      assert.deepEqual(message.at, { selector: "#box", x: 250, y: 250 })
      assert.deepEqual(parseFrameMessage(message), { type: "pointer", at: { selector: "#box", x: 250, y: 250 } })
      // At most every 50 ms, however fast it moves.
      const sentBefore = await page.evaluate(() => posts.filter((m) => m.type === "pointer").length)
      for (let x = 200; x < 400; x += 4) await page.mouse.move(x, 160)
      const sent = (await page.evaluate(() => posts.filter((m) => m.type === "pointer").length)) - sentBefore
      assert.ok(sent < 50 && sent > 0, `throttled to a few updates, got ${sent}`)

      // Scrolling the doc moves Ben's cursor with his box, and hides it once the box is off screen.
      await frame.evaluate(() => scrollTo(0, 120))
      await page.waitForTimeout(250)
      assert.ok(Math.abs((await cursors(frame))[0].y - 80) < 2)
      await frame.evaluate(() => scrollTo(0, 900))
      await page.waitForTimeout(250)
      assert.equal((await cursors(frame))[0].off, true)

      // Someone on an element the page doesn't have shows nowhere; a cursor that's gone is removed.
      await page.evaluate(
        (ben) => send({ type: "cursors", cursors: [{ ...ben, selector: "#nope" }], share: true }),
        BEN,
      )
      await page.waitForTimeout(100)
      assert.equal((await cursors(frame))[0].off, true)
      await page.evaluate(() => send({ type: "cursors", cursors: [], share: false }))
      await page.waitForTimeout(100)
      assert.deepEqual(await cursors(frame), [])

      // Malformed cursors, as anything could post, are left out.
      await page.evaluate(() => send({ type: "cursors", cursors: [{ key: 1, name: "x" }, null, "y"], share: false }))
      await page.waitForTimeout(100)
      assert.deepEqual(await cursors(frame), [])
      await context.close()
    } finally {
      await browser.close()
    }
  },
)

test("a cursor's name fades once it stays still, and comes back when it moves", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, frame } = await open(browser)
    await page.evaluate((ben) => send({ type: "cursors", cursors: [ben], share: false }), BEN)
    const still = () =>
      frame.evaluate(() =>
        document.querySelector("drop-comments").shadowRoot.querySelector(".pc").classList.contains("still"),
      )
    await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".pc"))
    assert.equal(await still(), false)
    await page.waitForTimeout(3200)
    assert.equal(await still(), true)
    await page.evaluate((ben) => send({ type: "cursors", cursors: [{ ...ben, x: 600 }], share: false }), BEN)
    await page.waitForTimeout(50)
    assert.equal(await still(), false)
    await context.close()
  } finally {
    await browser.close()
  }
})

const tints = (frame) =>
  frame.evaluate(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".ps i")].map((box) => {
      const r = box.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, color: getComputedStyle(box).backgroundColor }
    }),
  )

test(
  "a reader's selection goes up as its words' place, and the others' show tinted in their color",
  {
    timeout: 30_000,
  },
  async () => {
    const browser = await chromium.launch()
    try {
      const { context, page, frame } = await open(browser)
      // Alone too: whoever comes in next sees what's selected.
      await frame.evaluate(() => {
        const text = document.querySelector("#box").firstChild
        getSelection().setBaseAndExtent(text, 2, text, 5)
      })
      const selected = await page.waitForFunction(() => posts.findLast((m) => m.type === "selected"), null, {
        timeout: 3000,
      })
      const message = await selected.jsonValue()
      assert.deepEqual(message.at, { selector: "#box", start: 2, end: 5 })
      assert.deepEqual(parseFrameMessage(message), {
        type: "selected",
        at: { selector: "#box", start: 2, end: 5 },
        scope: 0,
        path: null,
      })
      await frame.evaluate(() => getSelection().removeAllRanges())
      await page.waitForFunction(() => posts.findLast((m) => m.type === "selected")?.at === null, null, {
        timeout: 3000,
      })
      assert.equal(
        parseFrameMessage({
          __drop: true,
          type: "selected",
          at: { selector: "#box", start: 5, end: 5 },
          scope: 0,
          path: null,
        }),
        null,
      )

      // Ben selected "box" and his pointer is out of the page: his words are tinted, with no cursor.
      const away = { key: BEN.key, name: BEN.name, color: BEN.color }
      await page.evaluate(
        (ben) => send({ type: "cursors", cursors: [{ ...ben, selection: { selector: "#box", start: 2, end: 5 } }] }),
        away,
      )
      await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".ps i"))
      const word = await frame.evaluate(() => {
        const range = document.createRange()
        range.setStart(document.querySelector("#box").firstChild, 2)
        range.setEnd(document.querySelector("#box").firstChild, 5)
        const r = range.getBoundingClientRect()
        return { left: r.left, top: r.top, width: r.width }
      })
      const [tint, ...extra] = await tints(frame)
      assert.equal(extra.length, 0)
      assert.ok(Math.abs(tint.left - word.left) < 1 && Math.abs(tint.top - word.top) < 1, "the tint covers the word")
      assert.ok(Math.abs(tint.width - word.width) < 1)
      assert.match(tint.color, /^color\(srgb 0\.88\d* 0\.11\d* 0\.28\d* \/ 0\.28\)$|^rgba\(225, 29, 72, 0\.28\)$/)
      assert.equal((await cursors(frame))[0].off, true)

      // It scrolls with the page, and goes once he selects nothing.
      await frame.evaluate(() => scrollTo(0, 40))
      await page.waitForTimeout(100)
      assert.ok(Math.abs((await tints(frame))[0].top - (word.top - 40)) < 1)
      await page.evaluate((ben) => send({ type: "cursors", cursors: [ben] }), away)
      await page.waitForTimeout(100)
      assert.deepEqual(await tints(frame), [])
      await context.close()
    } finally {
      await browser.close()
    }
  },
)

test("a retained app frame discards a pending selection from the previous route", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, frame } = await open(browser, { hosted: true })
    await frame.evaluate(async () => {
      const text = document.querySelector("#box").firstChild
      const changed = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }))
      getSelection().setBaseAndExtent(text, 0, text, 1)
      await changed
      history.pushState({}, "", "/next")
    })
    await page.waitForTimeout(250)
    assert.deepEqual(await page.evaluate(() => posts.filter((message) => message.type === "selected")), [])
    await frame.evaluate(() => {
      window.scopeReceived = new Promise((resolve) => {
        addEventListener("message", (event) => {
          if (event.source === parent && event.data?.type === "selection-scope") resolve()
        })
      })
    })
    await page.evaluate(() => send({ type: "selection-scope", scope: 1 }))
    await frame.evaluate(() => {
      return window.scopeReceived
    })
    await frame.evaluate(() => {
      const text = document.querySelector("#box").firstChild
      getSelection().setBaseAndExtent(text, 2, text, 5)
    })
    await page.waitForFunction(() => posts.some((message) => message.type === "selected"))
    const selected = await page.evaluate(() => posts.find((message) => message.type === "selected"))
    assert.deepEqual(parseFrameMessage(selected), {
      type: "selected",
      at: { selector: "#box", start: 2, end: 5 },
      scope: 1,
      path: "/next",
    })
    await context.close()
  } finally {
    await browser.close()
  }
})

test("a peer's tint is clipped to the reader's nested scrollports", { timeout: 30_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { context, page, frame } = await open(browser)
    await frame.evaluate(() => {
      document.querySelector("#box").innerHTML = `<div id="outer" style="width:180px;overflow:hidden">
        <div id="scroller" style="width:210px;overflow:auto">
          <div style="width:500px"><span id="word" style="margin-left:350px">selected</span></div>
        </div></div>`
    })
    await page.evaluate(
      (ben) => send({ type: "cursors", cursors: [{ ...ben, selection: { selector: "#word", start: 0, end: 8 } }] }),
      BEN,
    )
    await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".ps"))
    assert.deepEqual(await tints(frame), [])
    const edge = await frame.evaluate(() => {
      document.querySelector("#scroller").scrollLeft = 190
      return document.querySelector("#outer").getBoundingClientRect().right
    })
    await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".ps i"))
    const [clipped] = await tints(frame)
    assert.ok(clipped.width > 0 && Math.abs(clipped.left + clipped.width - edge) < 1)
    await frame.evaluate(() => {
      document.querySelector("#scroller").scrollLeft = 260
    })
    await frame.waitForFunction(
      () =>
        Number.parseFloat(document.querySelector("drop-comments").shadowRoot.querySelector(".ps i")?.style.width) > 30,
    )
    assert.ok((await tints(frame))[0].width > clipped.width)
    await context.close()
  } finally {
    await browser.close()
  }
})

for (const [position, containingBlock] of [
  ["fixed", ["transform", "translateZ(0)"]],
  ["absolute", ["position", "relative"]],
]) {
  test(
    `a peer's ${position} selection escapes an intervening overflow clip but not its containing block's clip`,
    { timeout: 30_000 },
    async () => {
      const browser = await chromium.launch()
      try {
        const { context, page, frame } = await open(browser)
        const word = await frame.evaluate((position) => {
          document.querySelector("#box").innerHTML = `<div id="shell" style="height:24px;overflow:hidden">
          <div style="position:${position};top:160px;left:120px"><span id="word">selected</span></div>
        </div>`
          const target = document.querySelector("#word")
          const range = document.createRange()
          range.selectNodeContents(target)
          const { left, top } = range.getBoundingClientRect()
          return { left, top, visible: document.elementFromPoint(left + 4, top + 4) === target }
        }, position)
        assert.equal(word.visible, true)
        await page.evaluate(
          (ben) => send({ type: "cursors", cursors: [{ ...ben, selection: { selector: "#word", start: 0, end: 8 } }] }),
          BEN,
        )
        await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".ps"))
        const [tint] = await tints(frame)
        assert.ok(tint && Math.abs(tint.left - word.left) < 1 && Math.abs(tint.top - word.top) < 1)

        await frame.evaluate(([property, value]) => {
          document.querySelector("#shell").style.setProperty(property, value)
        }, containingBlock)
        await frame.waitForFunction(
          () => !document.querySelector("drop-comments").shadowRoot.querySelector(".ps i"),
          null,
          { timeout: 5000 },
        )
        await context.close()
      } finally {
        await browser.close()
      }
    },
  )
}

test(
  "pointer-only updates and unrelated attribute churn do not rebuild unchanged selection tints",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const { context, page, frame } = await open(browser)
      const selection = { selector: "#box", start: 2, end: 5 }
      await page.evaluate(
        ({ ben, selection }) => send({ type: "cursors", cursors: [{ ...ben, x: 200, y: 200, selection }] }),
        { ben: BEN, selection },
      )
      await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".ps i"))
      await frame.evaluate(() => {
        const root = document.querySelector("drop-comments").shadowRoot
        const layer = root.querySelector(".ps")
        layer.querySelector("i").__kept = true
        window.__tintMutations = 0
        new MutationObserver(() => window.__tintMutations++).observe(layer, { childList: true })
      })

      for (const x of [250, 300, 350, 400, 450]) {
        await page.evaluate(
          ({ ben, selection, x }) => send({ type: "cursors", cursors: [{ ...ben, x, y: 200, selection }] }),
          { ben: BEN, selection, x },
        )
      }
      await frame.waitForFunction(() => {
        const node = document.querySelector("drop-comments").shadowRoot.querySelector(".pc")
        return node && Math.abs(new DOMMatrix(getComputedStyle(node).transform).m41 - (100 + 0.45 * 400)) < 2
      })
      assert.deepEqual(
        await frame.evaluate(() => ({
          kept: document.querySelector("drop-comments").shadowRoot.querySelector(".ps i")?.__kept === true,
          mutations: window.__tintMutations,
        })),
        { kept: true, mutations: 0 },
      )

      await frame.evaluate(() => {
        const box = document.querySelector("#box")
        for (let i = 0; i < 10; i++) box.setAttribute("data-noise", String(i))
      })
      await page.waitForTimeout(120)
      assert.deepEqual(
        await frame.evaluate(() => ({
          kept: document.querySelector("drop-comments").shadowRoot.querySelector(".ps i")?.__kept === true,
          mutations: window.__tintMutations,
        })),
        { kept: true, mutations: 0 },
      )
      await context.close()
    } finally {
      await browser.close()
    }
  },
)
