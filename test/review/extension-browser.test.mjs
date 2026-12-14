import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"
import { expect, test } from "vite-plus/test"
import { reviewScript } from "../../shared/review-script.ts"
import { pickFromMenu } from "./pill-menu.mjs"

const SITE = "https://shop.example.com"
const SCRIPT = reviewScript({ host: "extension" })

const html = `<!doctype html><html><body style="margin:0;padding:40px;font:16px sans-serif">
  <h1 id="price">Pro costs 12 € a month</h1>
</body></html>`

// The content script's side: a host whose send() answers as the extension's background would, and records each message.
async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } })
  await context.addInitScript(() => {
    const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
    Element.prototype.attachShadow = function (init) {
      return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
    }
    const shot = () => {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 20
      canvas.getContext("2d").fillRect(0, 0, 20, 20)
      return canvas.toDataURL()
    }
    const json = (status, body) => ({ status, type: "application/json", text: JSON.stringify(body) })
    const threads = {}
    window.sent = []
    window.fakeHost = {
      version: 1,
      drop: "https://drop.example.com",
      targets: [
        { id: "pr-12", name: "PR 12 review", access: "team" },
        { id: "notes", name: "Browser notes", access: "private" },
      ],
      async send(message) {
        window.sent.push(message)
        if (message.type === "session") return message.clear ? null : { name: "Ada", expiresAt: Date.now() + 3600_000 }
        if (message.type === "list")
          return json(200, {
            threads: threads[message.target] || [],
            waiting: window.waiting || 0,
            unseen: window.unseen,
          })
        if (message.type === "open") return { opened: true }
        if (message.type === "call" && message.path === "/api/review/prompt")
          return window.promptAnswer || json(200, { prompt: null })
        if (message.type === "presence") return json(404, { message: "No one else sees this review." })
        if (message.type === "capture") return { dataUrl: shot() }
        if (message.type === "call" && message.path === "/api/review/folder")
          return json(200, (window.folders || {})[message.target] || { folder: null })
        if (message.type === "call" && message.path === "/api/review/approval")
          return json(200, { approval: message.json.approved ? { by: "Ada", at: 0 } : null })
        if (message.type !== "upload") return json(200, {})
        const { data } = message
        const list = (threads[message.target] ||= [])
        const thread = {
          n: list.length + 1,
          requestId: data.requestId,
          body: data.body,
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
        }
        list.push(thread)
        return json(200, { n: thread.n, thread })
      },
    }
  })
  // Nothing but the site loads: the toolbar reaches Drop only through send().
  const elsewhere = []
  await context.route("**/*", (route) => {
    const url = route.request().url()
    if (new URL(url).origin === SITE) return route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
    elsewhere.push(url)
    return route.abort()
  })
  const page = await context.newPage()
  await page.goto(SITE + "/pricing")
  return { page, elsewhere, ui: page.locator("drop-review") }
}

async function inject(page) {
  await page.evaluate(() => {
    if (!window.stopPill || window.stopPill.signal.aborted) window.stopPill = new AbortController()
    globalThis.__dropReviewHost = Object.assign(window.fakeHost, { signal: window.stopPill.signal })
  })
  await page.addScriptTag({ content: SCRIPT })
}
const sent = (page, type) => page.evaluate((type) => window.sent.filter((m) => !type || m.type === type), type)

async function compose(page, ui, words) {
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await page.mouse.click(120, 60)
  await ui.getByRole("textbox", { name: "Comment" }).fill(words)
}

test("the extension's toolbar sends through its host, to the target it names, and only on a real press", async () => {
  const browser = await chromium.launch()
  try {
    const { page, elsewhere, ui } = await open(browser)
    await inject(page)
    await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
    assert.deepEqual(
      (await sent(page, "session"))[0],
      { v: 1, type: "session", target: "pr-12" },
      "the session is the background's, for the first target",
    )

    await compose(page, ui, "Should be 10 €")
    assert.equal(await ui.locator(".target").textContent(), "PR 12 review · Team")
    // A click or a submit a script makes sends nothing.
    await page.evaluate(() => {
      const root = document.querySelector("drop-review").shadowRoot
      root.querySelector(".pop [type=submit]").click()
      root.querySelector(".pop").requestSubmit()
    })
    await page.waitForTimeout(300)
    assert.equal((await sent(page, "upload")).length, 0)
    assert.equal(await ui.locator(".pop").isVisible(), true, "the note is still there")

    await ui.getByRole("button", { name: "Send" }).click()
    await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
    const [upload] = await sent(page, "upload")
    assert.equal(upload.target, "pr-12")
    assert.equal(upload.path, "/api/review/comments")
    assert.equal(upload.data.body, "Should be 10 €")
    assert.deepEqual(
      upload.files.map((file) => file.field),
      ["screenshot"],
    )
    assert.match(upload.files[0].type, /^image\/(webp|jpeg)$/)
    assert.ok(upload.files[0].base64.length > 0)
    assert.equal((await sent(page, "capture")).length, 1)
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.querySelector("drop-review")).opacity),
      "1",
      "shown again",
    )

    // The switch, in the list's head, moves the toolbar to another target with its own session and threads.
    await pickFromMenu(ui, "list")
    await ui.getByRole("combobox", { name: "Where comments go" }).selectOption("notes")
    await page.waitForFunction(() => window.sent.some((m) => m.type === "list" && m.target === "notes"))
    assert.ok(
      (await sent(page, "session")).some((m) => m.target === "notes" && m.chosen === true),
      "a target picked in the list is one the extension remembers",
    )
    assert.ok(!(await sent(page, "session")).slice(0, 1)[0].chosen, "the first session is not a choice")
    await compose(page, ui, "Note to self")
    assert.equal(await ui.locator(".target").isVisible(), true)
    assert.equal(await ui.getByRole("combobox", { name: "Comment destination" }).inputValue(), "notes")
    await ui.getByRole("button", { name: "Send" }).click()
    // This waits for the second upload itself.
    await page.waitForFunction(() => window.sent.filter((m) => m.type === "upload").length === 2)
    assert.equal((await sent(page, "upload")).at(-1).target, "notes")
    assert.deepEqual(elsewhere, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("the extension's Comments names the page's open comments, not what's new on the whole review", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      window.unseen = { count: 12, by: "Bo", at: 0, messages: [] }
    })
    await inject(page)
    await compose(page, ui, "Too pricey")
    await ui.getByRole("button", { name: "Send" }).click()
    await expect
      .poll(() => ui.locator("[data-action=comments]").getAttribute("title"))
      .toBe("Comment on the page. 1 open comment on this page")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a delayed receipt confirms Send without restoring a thread after sign-out", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      const answer = window.fakeHost.send
      window.fakeHost.send = async (message) => {
        if (message.type === "list" && window.releaseReceipt) return { status: 401 }
        const response = await answer(message)
        if (message.type === "upload") await new Promise((resolve) => (window.releaseReceipt = resolve))
        return response
      }
    })
    await inject(page)
    await page.waitForFunction(() => window.sent.some((message) => message.type === "list"))
    await compose(page, ui, "Saved just before disconnect")
    await ui.getByRole("button", { name: "Send", exact: true }).click()
    await page.waitForFunction(() => Boolean(window.releaseReceipt))
    await ui.locator(".pin.sending").waitFor({ state: "attached" })
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await ui.locator(".pin").waitFor({ state: "detached" })
    await page.evaluate(() => window.releaseReceipt())
    // Signed out before the receipt, the comment has no pin here: the toast says it went.
    await ui.getByText("Sent as #1.").waitFor()
    assert.equal(await ui.locator(".pin").count(), 0)
    await pickFromMenu(ui, "list")
    assert.equal(await ui.getByText("Saved just before disconnect", { exact: true }).count(), 0)
    assert.equal(await ui.locator(".pop textarea").inputValue(), "")
  } finally {
    await browser.close()
  }
}, 30_000)

test("the draft can move from private notes to a review without losing the text or pictures", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      window.fakeHost.target = "notes"
      window.fakeHost.targets = [
        { id: "site", name: "Pricing review", access: "public_comment" },
        { id: "notes", name: "Browser notes", access: "private" },
      ]
    })
    await inject(page)
    await compose(page, ui, "Show the yearly price")
    const draft = ui.locator(".pop")
    const picker = draft.getByRole("combobox", { name: "Comment destination" })
    assert.equal(await picker.isVisible(), true)
    const field = await draft.locator(".field").boundingBox()
    const tab = await picker.boundingBox()
    assert.ok(tab.y >= field.y + field.height, "the destination sits below the comment")
    assert.ok(Math.abs(tab.x + tab.width / 2 - (field.x + field.width / 2)) < 1, "the tab is centered")
    assert.equal(await picker.inputValue(), "notes")
    assert.equal(await draft.locator(".target").innerText(), "shop.example.com")
    assert.equal(await picker.locator("option:checked").textContent(), "shop.example.com · Private notes")
    assert.equal(await picker.getAttribute("title"), "shop.example.com · Private notes")
    await draft.locator("input[type=file]").setInputFiles({
      name: "price.png",
      mimeType: "image/png",
      buffer: await page.screenshot(),
    })
    await picker.selectOption("site")
    assert.equal(await draft.locator(".target").textContent(), "Pricing review · Public, anyone comments")
    assert.equal((await sent(page, "upload")).length, 0)
    await draft.getByRole("button", { name: "Send" }).click()
    await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
    const [upload] = await sent(page, "upload")
    assert.equal(upload.target, "site")
    assert.equal(upload.data.body, "Show the yearly price")
    assert.deepEqual(
      upload.files.map((file) => file.field),
      ["screenshot", "image"],
    )
    assert.equal((await sent(page, "capture")).length, 1)
    await pickFromMenu(ui, "list")
    assert.equal(await ui.getByRole("combobox", { name: "Where comments go" }).inputValue(), "site")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a screenshot retry cannot attach a viewport that scrolled since selection", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      document.body.style.minHeight = "2000px"
      const answer = window.fakeHost.send
      window.fakeHost.send = async (message) => {
        if (message.type === "capture" && !window.canCapture) {
          window.sent.push(message)
          throw new Error("Press the toolbar button first.")
        }
        return answer(message)
      }
    })
    await inject(page)
    await page.waitForFunction(() => window.sent.some((message) => message.type === "list"))
    await compose(page, ui, "Keep this draft")
    const retry = ui.getByRole("button", { name: "Retry screenshot" })
    await retry.waitFor()
    await page.evaluate(() => {
      window.canCapture = true
      window.scrollTo(0, 700)
    })
    await retry.click()
    await ui.getByText(/The page moved/).waitFor()
    assert.equal((await sent(page, "capture")).length, 1)
    assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Keep this draft")
    await ui.getByRole("button", { name: "Send without screenshot" }).click()
    await ui.getByText(/Sent as #1 without a screenshot/).waitFor()
    assert.deepEqual((await sent(page, "upload"))[0].files, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("a remembered target without a session still lets you pick another review", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      const send = window.fakeHost.send
      window.fakeHost.target = "notes"
      window.fakeHost.send = async (message) => {
        if (message.type === "session" && message.target === "notes") return null
        return send(message)
      }
    })
    await inject(page)
    await pickFromMenu(ui, "list")
    const picker = ui.getByRole("combobox", { name: "Where comments go" })
    assert.equal(await picker.inputValue(), "notes")
    await picker.selectOption("pr-12")
    await page.waitForFunction(() =>
      window.sent.some((message) => message.type === "list" && message.target === "pr-12"),
    )
    assert.equal((await sent(page, "upload")).length, 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("Copy prompt in the extension copies in the press, with a window fallback for older Drops or clipboard rejection", async () => {
  const browser = await chromium.launch()
  try {
    const { page, elsewhere, ui } = await open(browser)
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
    await page.evaluate(() => {
      window.waiting = 1
      window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ prompt: "Resolve #1" }) }
    })
    await inject(page)
    const copy = ui.getByRole("button", { name: "Copy prompt" })
    await copy.click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Resolve #1")
    await ui.getByText("Prompt copied.").waitFor()
    assert.deepEqual(await sent(page, "open"), [])

    // An older Drop has no /api/review/prompt: its window copies, as before.
    await page.evaluate(() => {
      window.promptAnswer = { status: 404, type: "application/json", text: "{}" }
    })
    await copy.click()
    await page.waitForFunction(() => window.sent.some((m) => m.type === "open"))
    assert.deepEqual(
      (await sent(page, "open")).map((m) => m.what),
      ["copy-prompt"],
    )

    await page.evaluate(() => {
      window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ prompt: "Resolve #2" }) }
      navigator.clipboard.writeText = () => Promise.reject(new DOMException("Clipboard denied", "NotAllowedError"))
    })
    await copy.click()
    await page.waitForFunction(() => window.sent.filter((message) => message.type === "open").length === 2)
    assert.deepEqual(
      (await sent(page, "open")).map(({ target, what }) => [target, what]),
      [
        ["pr-12", "copy-prompt"],
        ["pr-12", "copy-prompt"],
      ],
    )
    assert.deepEqual(elsewhere, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("Copy prompt leaves the new review target alone when a pending request fails", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      window.waiting = 1
      window.promptAnswer = new Promise((resolve) => {
        window.finishPrompt = () => resolve({ status: 404, type: "application/json", text: "{}" })
      })
    })
    await inject(page)
    await ui.getByRole("button", { name: "Copy prompt" }).click()
    await page.waitForFunction(() => window.sent.some((message) => message.path === "/api/review/prompt"))
    await pickFromMenu(ui, "list")
    await ui.getByRole("combobox", { name: "Where comments go" }).selectOption("notes")
    await page.waitForFunction(() =>
      window.sent.some((message) => message.type === "list" && message.target === "notes"),
    )
    await page.evaluate(async () => {
      window.finishPrompt()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.deepEqual(await sent(page, "open"), [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("the extension's folder comes from its host, for the review target only, and approves through it", async () => {
  const browser = await chromium.launch()
  try {
    const { page, elsewhere, ui } = await open(browser)
    await page.evaluate(() => {
      const item = (title, open, pr) => ({ title, kind: "site", pr, approved: false, open })
      const folder = { folder: { title: "Launch", open: "f" }, at: 0, approval: null, canApprove: true }
      const items = [item("Shop", "h0", true), item("Plan", "h1", false)]
      window.folders = { "pr-12": { ...folder, items }, notes: { ...folder, items } }
    })
    await inject(page)
    const slot = ui.locator("[slot=folder]")
    await slot.waitFor()
    assert.equal(await slot.locator("[data-act=items]").textContent(), "1/ 2")
    assert.equal(await ui.locator("[data-action=prev]").isDisabled(), true)

    // A click or an A the page's script makes approves nothing.
    await page.evaluate(() => {
      document
        .querySelector("drop-review")
        .shadowRoot.querySelector(".pill-actions")
        .shadowRoot.querySelector("[data-action=approve]")
        .click()
      document.documentElement.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }))
    })
    await page.waitForTimeout(300)
    assert.ok(!(await sent(page, "call")).some((m) => m.path === "/api/review/approval"))

    await ui.getByRole("button", { name: "Approve" }).click()
    await page.waitForFunction(() => window.sent.some((m) => m.type === "call" && m.path === "/api/review/approval"))
    const call = (await sent(page, "call")).find((m) => m.path === "/api/review/approval")
    assert.deepEqual(call, {
      v: 1,
      type: "call",
      target: "pr-12",
      path: "/api/review/approval",
      method: "POST",
      json: { approved: true },
    })
    await expect
      .poll(() => ui.locator("[data-action=approve]").getAttribute("title"))
      .toBe("Approved by Ada · undo (A)")

    // Someone's own notes are never in a folder: the toolbar doesn't ask, and the slot goes.
    await pickFromMenu(ui, "list")
    await ui.getByRole("combobox", { name: "Where comments go" }).selectOption("notes")
    await page.waitForFunction(() => window.sent.some((m) => m.type === "list" && m.target === "notes"))
    await slot.waitFor({ state: "hidden" })
    assert.ok(!(await sent(page, "call")).some((m) => m.path === "/api/review/folder" && m.target === "notes"))
    assert.deepEqual(elsewhere, [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("two targets with a thread #1 put their pins on different elements", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      const second = document.createElement("h2")
      second.id = "other"
      second.style.marginTop = "200px"
      second.textContent = "Other heading"
      document.body.append(second)
      const send = window.fakeHost.send
      window.fakeHost.send = async (message) => {
        if (message.type !== "list") return send(message)
        const selector = message.target === "notes" ? "#other" : "#price"
        const thread = {
          n: 1,
          author: { name: "Ada" },
          body: selector,
          element: { selector },
          createdAt: Date.now(),
          replies: [],
        }
        return { status: 200, type: "application/json", text: JSON.stringify({ threads: [thread] }) }
      }
    })
    await inject(page)
    const at = async (selector) => {
      const box = await page.locator(selector).boundingBox()
      return `${Math.round(box.x)}px ${Math.round(box.y)}px`
    }
    const first = await at("#price")
    const second = await at("#other")
    const waitForPin = (translate) =>
      page.waitForFunction(
        (expected) =>
          document.querySelector("drop-review")?.shadowRoot.querySelector(".pin")?.style.translate === expected,
        translate,
      )
    await waitForPin(first)
    await pickFromMenu(ui, "list")
    await ui.getByRole("combobox", { name: "Where comments go" }).selectOption("notes")
    await waitForPin(second)
  } finally {
    await browser.close()
  }
}, 30_000)

test("only its host takes the toolbar off, not the page; a second copy waits for that, and a new one starts after", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await inject(page)
    await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
    await page.waitForFunction(() => window.sent.some((m) => m.type === "list"))
    // Injected again while it runs: nothing new.
    const before = (await sent(page)).length
    await inject(page)
    assert.equal(await page.locator("drop-review").count(), 1)
    assert.equal((await sent(page)).length, before)

    await page.evaluate(() => window.dispatchEvent(new Event("drop-review:yield")))
    assert.equal(await page.locator("drop-review").count(), 1, "a page can't remove the extension's toolbar")
    await page.evaluate(() => window.stopPill.abort())
    assert.equal(await page.locator("drop-review").count(), 0)
    const after = (await sent(page)).length
    // What would make a running toolbar ask Drop again: focus, and a single-page app's new address.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"))
      history.pushState(null, "", "/plans")
      document.body.append(document.createElement("p"))
    })
    await page.waitForTimeout(1500)
    assert.equal((await sent(page)).length, after, "nothing is sent after it stops")

    await inject(page)
    await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
    await page.waitForFunction((after) => window.sent.slice(after).some((m) => m.type === "list"), after)
    assert.equal((await sent(page, "list")).at(-1).page, "/plans")
  } finally {
    await browser.close()
  }
}, 30_000)

test("shown by itself the hand starts folded, and an unlinked extension asks to connect only at Send, keeping the note", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      const answer = window.fakeHost.send
      window.fakeHost.collapsed = true
      window.fakeHost.targets = [{ id: "notes", name: "My notes", access: "Private" }]
      window.fakeHost.send = async (message) => {
        if (message.type === "session") {
          window.sent.push(message)
          return null
        }
        if (message.type === "connect") {
          window.sent.push(message)
          throw new Error("Connect to Drop in the tab that opened, then press Send again.")
        }
        return answer(message)
      }
    })
    await inject(page)
    const pill = ui.locator("drop-review-pill")
    await pill.waitFor({ state: "attached" })
    assert.equal(await pill.getAttribute("collapsed"), "", "folded")
    assert.equal(await page.evaluate(() => globalThis.__dropReviewHost.unfold()), true, "the toolbar button opens it")
    assert.equal(await pill.getAttribute("collapsed"), null)
    assert.equal(
      await page.evaluate(() => globalThis.__dropReviewHost.unfold()),
      false,
      "and on an open one, does nothing",
    )
    await compose(page, ui, "Should be 10 €")
    assert.equal(await ui.locator(".target").isHidden(), true)
    assert.equal(
      await ui.getByRole("button", { name: "Send" }).getAttribute("title"),
      "Send to shop.example.com · Private notes (Enter)",
    )
    assert.equal((await sent(page, "connect")).length, 0, "drawing and writing ask nothing")
    await ui.getByRole("button", { name: "Send" }).click()
    await ui.getByText("Connect to Drop in the tab that opened, then press Send again.").waitFor()
    assert.equal((await sent(page, "connect")).length, 1)
    assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Should be 10 €")
  } finally {
    await browser.close()
  }
}, 30_000)

for (const [name, type] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
])
  test(`${name}: in the extension only the reviewer's own paste sends, and only while editable`, async () => {
    const browser = await type.launch({
      firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
    })
    try {
      const { page, ui } = await open(browser)
      await page.evaluate(() => {
        const answer = window.fakeHost.send
        window.fakeHost.send = async (message) => {
          if (message.type === "capture") await new Promise((release) => (window.releaseCapture = release))
          return answer(message)
        }
      })
      await inject(page)
      await compose(page, ui, "")
      await page.evaluate(() => {
        const data = new DataTransfer()
        data.setData("text/plain", "Should be 10 €")
        const note = document.querySelector("drop-review").shadowRoot.querySelector(".pop textarea")
        // Firefox leaves a constructed ClipboardEvent's clipboardData empty, so the data goes on the event itself.
        const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true })
        Object.defineProperty(paste, "clipboardData", { value: data })
        note.dispatchEvent(paste)
      })
      await page.waitForTimeout(300)
      assert.equal((await sent(page, "upload")).length, 0)
      assert.equal(await ui.locator(".pop").isVisible(), true)

      if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
      await page.evaluate(() => navigator.clipboard.writeText("Should be 10 €"))
      const note = ui.getByRole("textbox", { name: "Comment" })
      await note.focus()
      await page.keyboard.press("ControlOrMeta+V")
      await ui.locator(".pop textarea[readonly]").waitFor()
      await page.evaluate(() => navigator.clipboard.writeText("Should be 20 €"))
      await note.evaluate((field) => field.select())
      await page.keyboard.press("ControlOrMeta+V")
      assert.equal(await note.inputValue(), "Should be 10 €")
      await page.waitForFunction(() => window.releaseCapture)
      await page.evaluate(() => window.releaseCapture())
      await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
      assert.deepEqual(
        (await sent(page, "upload")).map((upload) => upload.data.body),
        ["Should be 10 €"],
      )
    } finally {
      await browser.close()
    }
  }, 30_000)
