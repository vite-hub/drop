import assert from "node:assert/strict"
import { mkdir, readFile } from "node:fs/promises"
import { DatabaseSync } from "node:sqlite"
import { crc32, deflateSync } from "node:zlib"
import { chromium } from "playwright"
import { openPhoneActions } from "./phone-actions.mjs"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/live-versions.mjs checks that an open viewer takes a newly published
// version in place. Run it against a local Drop built for VPS (`DROP_HOST=vps nuxt build`, then
// `DROP_TEST_SIGNIN=true node .output/server/index.mjs`): `nuxt dev` serves no Realtime sockets, and the viewer hears of
// a new version through the memory driver's "latest" room. Add `DROP_CONTENT_ORIGIN=http://*-drop.localhost:3027` to the
// server to run the HTML, app and canvas steps in frames on an origin per drop, as drop.vitehub.dev serves them.
//
// Each drop is open twice: a guest on its public link (/d/<id>) and its owner on /drops/<id>. Before a publish, `mark`
// tags the window and the viewer's toolbar; after it, `kept` checks both tags are still there, so the page neither
// reloaded nor remounted the viewer. A step per drop kind adds its own state to `mark` and `kept` (the frame, the
// scroll anchor, an image's zoom, a video's time, a board's camera) and its own checks. STEPS=2 runs only step 2.
// Screenshots go to tmp/live-versions/. Exit 1 when any step failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up accounts")
const shots = new URL("../../tmp/live-versions/", import.meta.url).pathname
await mkdir(shots, { recursive: true })
const WAIT = 30_000
// How long a held version must stay held: longer than the latest room takes to tell an idle viewer (about a second).
const HOLD_MS = Number(process.env.HOLD_MS ?? 5000)
const BAR = '[role="group"][aria-label="Document tools"]'

async function openInboxDetails(page) {
  const panel = page.locator("#drop-review [data-slot=workbench-panel]")
  if (!(await panel.getByRole("tab").first().isVisible()))
    await page.locator(BAR).getByRole("button", { name: "Sidebar" }).click()
  const details = panel.getByRole("tab", { name: "Details" })
  if (await details.isVisible()) await details.click()
  else {
    await panel.getByRole("button", { name: "Open tab" }).click()
    await page.getByRole("menuitem", { name: "Details" }).click()
  }
  return panel.locator("[data-drop-details]")
}

async function openDone(page) {
  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("dialog", { name: "Search" }).getByRole("textbox").fill("Done in Inbox")
  await page.getByRole("option", { name: "Done in Inbox", exact: true }).click()
  await page.waitForURL((url) => url.searchParams.get("view") === "done")
}

const phoneLip = (page) => page.locator("[data-phone-lip]")

const browser = await chromium.launch()
const results = []
const only = process.env.STEPS?.split(",").map((value) => value.trim())

/** Runs one step; a failed check fails the step and the run moves on. */
async function step(name, run) {
  if (only && !only.includes(name.split(".")[0])) return
  const failures = []
  const check = (ok, what) => {
    if (!ok) failures.push(what)
    return ok
  }
  try {
    await run(check)
  } catch (error) {
    // Every frame of this file, so a failure inside a shared helper also names the line that called it.
    const lines = error instanceof Error ? [...new Set(error.stack?.match(/live-versions\.mjs:\d+/g))].join(" < ") : ""
    failures.push(
      `threw: ${error instanceof Error ? error.message.split("\n")[0] : error}${lines ? ` (${lines})` : ""}`,
    )
  }
  results.push({ name, failures })
  console.log(`${failures.length ? "FAIL" : "PASS"} ${name}${failures.map((line) => `\n  - ${line}`).join("")}`)
}

async function api(context, path, body, method = body ? "POST" : "GET") {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method,
    headers: { origin: origin.origin },
    ...(body ? { data: body } : {}),
  })
  const text = await response.text()
  if (!response.ok()) {
    const error = new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 200)}`)
    error.retryAfter = Number(response.headers()["x-retry-after"])
    error.status = response.status()
    throw error
  }
  return text ? JSON.parse(text) : null
}

/** Signs a new person up. Better Auth allows a few sign-ups per window and keeps the count in the database, so the
 * second suite of a CI run, on the same database, waits for the window to pass instead of failing on a 429. */
async function signUp(context, name, email) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api(context, "/api/auth/sign-up/email", { name, email, password: "live-versions-password" })
    } catch (error) {
      if (error?.status !== 429 || attempt === 2) throw error
      await new Promise((resolve) => setTimeout(resolve, (error.retryAfter > 0 ? error.retryAfter : 10) * 1000 + 250))
    }
  }
}

/** Chooses Anyone for sign-ups, as an admin does in the Console. The Console operation needs a Console session, which
 * a script has not got, so this writes the row that operation stores, in the database of the built server. */
function openSignUps() {
  const database = new DatabaseSync(process.env.DROP_DATABASE_URL.replace(/^file:/, ""))
  database
    .prepare(
      "INSERT OR REPLACE INTO verification (id, identifier, value, expires_at) VALUES ('open-sign-ups', 'vitehub-sign-up-mode', 'open', 253402214400000)",
    )
    .run()
  database.close()
}

/** Publishes a Markdown drop, or its next version with `supersedes`, and shares it on a public link. */
async function publish(owner, title, body, supersedes) {
  const drop = await api(owner, "/api/drops", {
    filename: "plan.md",
    title,
    content: `# ${title}\n\n${body}\n`,
    supersedes,
  })
  if (!supersedes) await api(owner, `/api/drops/${drop.id}`, { share: "public_comment" }, "PATCH")
  return drop
}

/** The text of every frame under the page: the doc renders in one. */
async function frameText(page) {
  const texts = await Promise.all(
    page
      .frames()
      .slice(1)
      .map((frame) => frame.evaluate(() => document.body?.innerText ?? "").catch(() => "")),
  )
  return texts.join("\n")
}

/** Polls `condition` until it answers or `timeout` passes; a poll that throws counts as "not yet". */
async function until(condition, timeout = WAIT) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await Promise.resolve()
      .then(condition)
      .catch(() => false)
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}
const shows = (page, text, timeout) => until(async () => (await frameText(page)).includes(text), timeout)

async function open(page, path, selector) {
  await page.goto(new URL(path, origin).href)
  await waitForHydration(page, selector)
}

async function waitForHydration(page, selector = BAR) {
  await page.locator(selector).first().waitFor({ state: "attached", timeout: WAIT })
  await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false, null, {
    timeout: WAIT,
  })
}

/** Tags what a reload or a remount would replace. Kind steps add their own tags here. */
const mark = (page) =>
  page.evaluate((bar) => {
    window.__mark = 1
    document.querySelector(bar).__mark = 1
  }, BAR)
/** Which tags survived: `window` false means the page reloaded, `viewer` false that the viewer remounted. */
const kept = (page) =>
  page.evaluate((bar) => ({ window: window.__mark === 1, viewer: document.querySelector(bar)?.__mark === 1 }), BAR)
function checkKept(check, state, who) {
  check(state.window, `${who}: the page didn't reload`)
  check(state.viewer, `${who}: the viewer stayed mounted (its toolbar is the same element)`)
}

const visibleAction = (action) => action.evaluate((el) => el.checkVisibility({ opacityProperty: true }))
const shot = (page, name) => page.screenshot({ path: `${shots}${name}.png` })
const commentMode = (page) => page.getByRole("button", { name: /^Comments/ }).first()
const newComment = (page) => page.getByRole("region", { name: "New comment" }).getByRole("textbox", { name: "Comment" })

// The owner publishes; a guest, in a context of their own, reads the public link.
const owner = await browser.newContext({ viewport: { width: 1400, height: 900 } })
await signUp(owner, "Owner", `live-${crypto.randomUUID()}@example.test`)
openSignUps()
const guest = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const errors = []
const tab = async (context) => {
  const page = await context.newPage()
  page.on("pageerror", (error) => errors.push(error.message))
  return page
}

/** Publishes a file as a drop, or as the next version of `supersedes`, and shares a new drop on a public link. */
async function upload(context, name, mimeType, buffer, supersedes) {
  const response = await context.request.fetch(new URL("/api/files", origin).href, {
    method: "POST",
    headers: { origin: origin.origin },
    multipart: { file: { name, mimeType, buffer }, ...(supersedes ? { supersedes } : {}) },
  })
  if (!response.ok())
    throw new Error(`POST /api/files answered ${response.status()}: ${(await response.text()).slice(0, 200)}`)
  const drop = await response.json()
  if (!supersedes) await api(context, `/api/drops/${drop.id}`, { share: "public_comment" }, "PATCH")
  return drop
}

function png(width, height, [red, green, blue]) {
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: width }, () => [red, green, blue]).flat()),
  ])
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

/** A PDF with `count` pages, each saying `label` and its number. */
function pdf(count, label) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${count} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  for (let page = 1; page <= count; page++) {
    const text = `BT /F1 36 Tf 72 700 Td (${label} page ${page}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + (page - 1) * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    )
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  }
  let out = "%PDF-1.4\n"
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, "latin1")
}

// Solid-colour clips of 30, 31 and 32 seconds, a few KB each, so the run needs no ffmpeg:
// `ffmpeg -f lavfi -i color=c=0x3366cc:size=32x32:rate=1:duration=30 -c:v libvpx -b:v 1k -g 10 clip-30.webm`
const webm = (seconds) => readFile(new URL(`fixtures/clip-${seconds}.webm`, import.meta.url))

const rectangle = (id, index, x, color) => ({
  id,
  index,
  type: "rectangle",
  x,
  y: 0,
  width: 200,
  height: 120,
  angle: 0,
  strokeColor: color,
  backgroundColor: color,
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
})
const board = (...elements) => Buffer.from(JSON.stringify({ type: "excalidraw", version: 2, elements }))

/** The bounding box of the pixels near `color` in a screenshot of the page, or null. */
async function colorBox(page, [red, green, blue]) {
  const picture = (await page.screenshot()).toString("base64")
  return page.evaluate(
    async ([data, want]) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext("2d")
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
      let box = null
      for (let at = 0; at < pixels.length; at += 4) {
        if (
          Math.abs(pixels[at] - want[0]) + Math.abs(pixels[at + 1] - want[1]) + Math.abs(pixels[at + 2] - want[2]) >
          40
        )
          continue
        const x = (at / 4) % canvas.width
        const y = Math.floor(at / 4 / canvas.width)
        box = box
          ? {
              left: Math.min(box.left, x),
              top: Math.min(box.top, y),
              right: Math.max(box.right, x),
              bottom: Math.max(box.bottom, y),
            }
          : { left: x, top: y, right: x, bottom: y }
      }
      return box
    },
    [picture, [red, green, blue]],
  )
}
const sameBox = (first, second) =>
  Boolean(first && second) &&
  ["left", "top", "right", "bottom"].every((side) => Math.abs(first[side] - second[side]) <= 2)

// The media steps share one open pair of viewers; `freshReaders` opens a new Markdown drop in both.
let doc, reader, writer, viewers
async function freshReaders() {
  ;({ reader, writer, viewers } = await openReaders(V1))
  doc = { id: new URL(writer.url()).pathname.split("/").pop() }
}

/** Runs `run` for the public reader and the owner, each on a drop of their own kind, then closes nothing. */
const both = async (run) => {
  for (const viewer of viewers) await run(viewer)
}

const V1 = "The first version's only paragraph."
const V2 = "The second version replaced it."
const V3 = "The third version, held while a comment is written."
async function openReaders(first, { ownerQuery = "", poll = "" } = {}) {
  const title = "Live plan"
  const doc = await publish(owner, title, first + poll)
  const reader = await tab(guest)
  const writer = await tab(owner)
  const viewers = [
    { page: reader, who: "public link", path: `/d/${doc.id}` },
    { page: writer, who: "/drops", path: `/drops/${doc.id}${ownerQuery}` },
  ]
  for (const { page, path } of viewers) await open(page, path)
  return { reader, writer, viewers, next: (body) => publish(owner, title, body + poll, doc.id) }
}

async function checkHeld(check, reader, writer, before, after) {
  check(await shows(reader, after), "the idle public reader shows the new version")
  await writer.waitForTimeout(HOLD_MS)
  const text = await frameText(writer)
  check(text.includes(before) && !text.includes(after), "the writer still reads the previous version")
}

await step("1. Markdown: both viewers show v2 in place", async (check) => {
  const { viewers, next } = await openReaders(V1)
  for (const { page, who } of viewers) {
    check(await shows(page, V1), `${who}: v1 shows`)
    await mark(page)
  }
  await next(V2)
  for (const { page, who } of viewers) {
    check(await shows(page, V2), `${who}: v2 shows without a reload`)
    checkKept(check, await kept(page), who)
    await shot(page, `1-${who.replace(/\W+/g, "-")}`)
  }
})

await step("2. Markdown: an open annotation composer holds a publish until it closes", async (check) => {
  const { reader, writer: page, next } = await openReaders(V1)
  await mark(page)
  if ((await commentMode(page).getAttribute("aria-pressed")) !== "true") await commentMode(page).click()
  const box = await page.locator("iframe").first().boundingBox()
  assert.ok(box, "the doc's frame is on the page")
  await page.mouse.click(box.x + box.width / 2, box.y + 120)
  await newComment(page).waitFor({ timeout: WAIT })
  const draft = "Half a thought about the first version"
  await newComment(page).fill(draft)

  await next(V3)
  await checkHeld(check, reader, page, V1, V3)
  check(
    (await newComment(page)
      .inputValue()
      .catch(() => "")) === draft,
    "the draft is untouched",
  )
  await shot(page, "2-held")

  await page.keyboard.press("Escape")
  if ((await commentMode(page).getAttribute("aria-pressed")) === "true") await commentMode(page).click()
  check(await shows(page, V3), "the new version shows once the composer and comments close")
  checkKept(check, await kept(page), "/drops")
  await shot(page, "2-applied")
})

await step("3. Markdown: a whole-page draft holds a publish until the card closes", async (check) => {
  const { reader, writer, next } = await openReaders(V1)
  const trigger = commentMode(writer)
  await trigger.click()
  const field = writer.getByRole("textbox", { name: "Comment on this item" })
  const draft = "A whole-page draft about the first version"
  await field.fill(draft)

  await next(V2)
  await checkHeld(check, reader, writer, V1, V2)
  check((await field.inputValue()) === draft, "the whole-page draft is untouched")
  await trigger.click()
  check(await shows(writer, V2), "the new version shows after closing the whole-page card")
  await trigger.click()
  check((await field.inputValue()) === "", "the old draft cannot be sent on the new version")
})

async function openChat(page) {
  await page.locator(BAR).getByRole("button", { name: "Sidebar", exact: true }).click({ timeout: WAIT })
  await page.locator(".launcher").getByRole("button", { name: "Chat", exact: true }).click({ timeout: WAIT })
}

await step("4. Markdown: a draft answer holds a publish until its reply is cancelled", async (check) => {
  const poll = "\n\n::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::"
  const { reader, writer, next } = await openReaders(V1, { poll })
  await openChat(writer)
  await writer.getByRole("button", { name: "Reply to: Which layout?" }).click({ timeout: WAIT })
  const field = writer.getByRole("textbox", { name: "Message" })
  const draft = "A different layout for the first version"
  await field.fill(draft)

  await next(V2)
  await checkHeld(check, reader, writer, V1, V2)
  check((await field.inputValue()) === draft, "the draft answer is untouched")
  await writer.getByRole("button", { name: "Cancel the reply" }).click()
  check(await shows(writer, V2), "the new version shows after cancelling the reply")
})

await step("4b. Markdown: a second multi-select poll opens on its own message in new and open Chat", async (check) => {
  const poll = ["layout", "colors"]
    .map((id) => `\n\n::poll{#${id} multiple}\nChoose ${id}\n\n- [ ] One\n- [ ] Two\n::`)
    .join("")
  // Trailing polls only appear in Chat. Mid-document polls also have inline buttons.
  const { writer } = await openReaders(V1 + poll + "\n\nAfter the questions.")
  const frame = writer.frameLocator('iframe[title="Live plan"]:not([inert])')
  const target = frame.locator('[data-question="colors"]')
  const linked = writer.locator("[data-message][data-flash]", { hasText: "Choose colors" })
  await target.click({ timeout: WAIT })
  check(await until(() => linked.isVisible()), "Chat opens on the second question")
  await linked.waitFor({ state: "detached", timeout: WAIT })
  await target.click({ timeout: WAIT })
  check(await until(() => linked.isVisible()), "the second question lights up again with Chat already mounted")
})

await step("4c. Markdown: a drop with an unread reply hydrates as the server rendered it", async (check) => {
  const doc = await publish(owner, "Commented plan", V1)
  const comment = { kind: "page", selector: "", ox: 0, oy: 0, body: "A comment of the owner's" }
  const thread = await api(owner, `/api/drops/${doc.id}/comments`, comment)
  await api(guest, `/api/comments/${thread.id}/replies`, { body: "A reply its owner hasn't read" })
  const page = await tab(owner)
  const mismatches = []
  page.on("console", (message) => {
    if (message.text().includes("Hydration")) mismatches.push(message.text())
  })
  // The Inbox loads in the browser only, and its button in the pill hydrates after the list is there.
  await open(page, `/drops/${doc.id}`)
  const unread = page.locator(BAR).getByRole("button", { name: "Inbox, unread notification" })
  check(await until(() => unread.isVisible()), "the Inbox button shows the unread reply")
  check(!mismatches.length, `the page hydrates without mismatches (${mismatches[0]})`)
  await page.close()
})

await step("5. Markdown: a dismissed editor stays closed after a publish", async (check) => {
  const { reader, writer, next } = await openReaders(V1, { ownerQuery: "?edit=1" })
  const editor = writer.locator(".drop-doc .ProseMirror")
  await editor.waitFor({ timeout: WAIT })
  await editor.focus()
  await writer.keyboard.press("Escape")
  await editor.waitFor({ state: "hidden", timeout: WAIT })

  await next(V2)
  check(await shows(reader, V2), "the idle public reader shows v2")
  check(await shows(writer, V2), "the owner follows v2 without reopening the editor")
  check(!(await editor.isVisible()), "the editor stays closed")
})

await step("5b. Markdown: click, type, publish in place and comment from the same toolbar", async (check) => {
  const doc = await publish(owner, "Trip", "First stop.\n\nFirst stop.\n\nSecond stop.")
  const page = await tab(owner)
  let opens = 0
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/edit")) opens++
  })
  const releaseRequest = Promise.withResolvers()
  await page.route(
    `**/drops/${doc.id}/edit`,
    async (route) => {
      await releaseRequest.promise
      await route.continue()
    },
    { times: 1 },
  )
  const release = Promise.withResolvers()
  let connecting = false
  await page.routeWebSocket(/\/_vitehub\/realtime\/drafts\/.*\.md/, async (socket) => {
    connecting = true
    await release.promise
    socket.connectToServer()
  })
  await open(page, `/drops/${doc.id}`)
  const editor = page.locator(".drop-doc .ProseMirror")
  await mark(page)
  const reader = await tab(guest)
  await open(reader, `/d/${doc.id}`)
  const click = async () => {
    const frame = await until(() => docFrame(page))
    await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
    await frame
      .getByText("First stop.", { exact: true })
      .nth(1)
      .click({ position: { x: 1, y: 8 } })
  }
  const typeOnOpen = async (text) => {
    await page.evaluate((text) => {
      window.buffered = null
      function type(event) {
        if (!event.target.matches('textarea[aria-label="Document text"]')) return
        document.removeEventListener("focusin", type)
        document.execCommand("insertText", false, text)
        window.buffered = event.target.value
      }
      document.addEventListener("focusin", type)
    }, text)
    await Promise.all([page.waitForRequest(`**/drops/${doc.id}/edit`), click()])
    check((await page.evaluate(() => window.buffered)) === text, "typed into the handoff buffer before draft sync")
  }
  await shows(page, "First stop.")
  check(opens === 0, "reading does not open a draft")
  await click()
  const original = await docFrame(page)
  const title = await original.locator("article h1").boundingBox()
  const caret = original.locator("drop-comments .ec")
  await caret.waitFor({ state: "visible" })
  await page.waitForTimeout(500)
  check(opens === 0 && !(await editor.count()) && (await caret.isVisible()), "a tap just places the caret")
  await shot(page, "5b-caret")
  await page.keyboard.press("Escape")
  await caret.waitFor({ state: "hidden" })
  await page.keyboard.press("e")
  await page.waitForTimeout(500)
  check(opens === 0 && !(await editor.count()), "E does not open the editor")
  const previewVisible = async () => {
    const frame = await docFrame(page)
    if (!frame) return false
    const paragraphs = frame.locator("article.typeset > p")
    return (
      (await paragraphs.nth(1).isVisible()) &&
      (await paragraphs.nth(1).innerText()) === "Our First stop." &&
      (await paragraphs.first().innerText()) === "First stop."
    )
  }
  try {
    await typeOnOpen("Our ")
    check(await until(previewVisible, 3000), "typing shows in the second paragraph before the draft request finishes")
    const frame = await docFrame(page)
    await caret.waitFor({ state: "visible" })
    await frame.getByText("Second stop.", { exact: true }).click()
    await caret.waitFor({ state: "hidden" })
    await page.keyboard.type("123")
    check(await previewVisible(), "another reader click does not erase the pending preview")
    releaseRequest.resolve()
    check(await until(() => connecting, 3000), "the edit starts a draft connection")
    check(await previewVisible(), "typing shows in the second paragraph while the draft is still connecting")
    check(!(await page.getByText("Loading the doc").isVisible()), "the reader stays on screen")
  } finally {
    releaseRequest.resolve()
    release.resolve()
  }
  await editor.getByText("Our First stop.", { exact: true }).waitFor()
  check((await editor.locator("p").nth(1).textContent()) === "Our First stop.", "typing reached the clicked paragraph")
  check(!(await page.getByRole("button", { name: "Copy text", exact: true }).isVisible()), "the buffer was inserted")
  checkKept(check, await kept(page), "editing")
  const bar = page.locator(BAR)
  check(await visibleAction(bar), "the document tools stay visible")
  check(await commentMode(page).isVisible(), "Comments stays on the toolbar")
  check(await bar.getByRole("button", { name: "More", exact: true }).isVisible(), "More stays on the toolbar")
  check(!(await page.locator("[data-edit-actions]").count()), "there is no separate editor toolbar")
  check(
    !(await page.getByRole("button", { name: /^(Save|Publish|Done)$/ }).count()),
    "no manual publish or finish step",
  )
  const heading = await editor.locator("h1").boundingBox()
  check(Math.abs(heading.height - title.height) < 1 && Math.abs(heading.y - title.y) < 1, "the heading stays in place")
  await shot(page, "5b-typing")
  check(await shows(reader, "Our First stop."), "a reader sees the first change while the author keeps editing")
  const second = editor.getByText("Second stop.", { exact: true })
  await second.click()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.type("Last stop.")
  check(await shows(reader, "Last stop."), "a reader also sees the next save in the same version")
  check((await api(owner, `/api/drops/${doc.id}`)).version === 2, "two saves made one new version")
  check(
    opens === 1 && (await editor.evaluate((el) => el.contains(document.activeElement))),
    "the caret stayed in place",
  )
  await page.keyboard.type(" Done.")
  await commentMode(page).click()
  const field = listField(page)
  await field.waitFor({ timeout: WAIT })
  check(await editor.isVisible(), "Comments opens beside the text being edited")
  await field.fill("Ready to go")
  await field.press("Enter")
  check(
    await until(async () =>
      (await api(owner, `/api/drops/${doc.id}/comments`)).some(
        (comment) => comment.body === "Ready to go" && comment.version === 2,
      ),
    ),
    "the comment belongs to the edited version",
  )
  await open(page, `/drops/${doc.id}`)
  await bar.getByRole("button", { name: "More", exact: true }).press("Enter")
  await page.getByRole("menuitem", { name: "Edit document", exact: true }).press("Enter")
  await editor.waitFor()
  check(
    await until(() => editor.evaluate((el) => el.contains(document.activeElement))),
    "keyboard users can start typing from More",
  )
  await reader.close()
  await page.close()
})

await step("5c. Markdown: the bottom edge and the chat it opens stay above the phone keyboard", async (check) => {
  const doc = await publish(owner, "Trip", "First stop.")
  const phone = await browser.newContext({
    storageState: await owner.storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  try {
    for (const typeFirst of [false, true]) {
      const page = await tab(phone)
      await open(page, `/drops/${doc.id}`)
      const frame = await until(() => docFrame(page))
      await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
      await frame.getByText("First stop.", { exact: true }).tap({ position: { x: 1, y: 8 } })
      await frame.locator("drop-comments .ec").waitFor({ state: "visible" })
      await page.setViewportSize({ width: 390, height: 455 })
      await page.locator(".review-dock[data-keyboard]").waitFor({ timeout: WAIT })
      const lip = phoneLip(page)
      if (typeFirst) {
        await page.keyboard.type("Our ")
        await page.locator(".drop-doc .ProseMirror").getByText("Our First stop.").waitFor({ timeout: WAIT })
      }
      const box = await lip.boundingBox()
      check(box && box.y + box.height <= 455, "the bottom edge sits above the keyboard")
      const field = page.getByRole("textbox", { name: "Message" })
      check(await field.isHidden(), "no field shows while typing in the document")
      if (typeFirst) await shot(page, "5c-phone")
      await lip.tap({ timeout: WAIT })
      await field.waitFor({ timeout: WAIT })
      check(
        await until(async () => {
          const placed = await field.boundingBox()
          return placed && placed.y + placed.height <= 455
        }),
        "the chat's field fits above the keyboard",
      )
      if (typeFirst) {
        await field.fill("A comment in progress")
        await page.getByRole("button", { name: "Close" }).tap({ timeout: WAIT })
        const editor = page.locator(".drop-doc .ProseMirror")
        await editor.getByText("Our First stop.", { exact: true }).tap({ position: { x: 1, y: 8 }, timeout: WAIT })
        await page.keyboard.type("Then ")
        await editor.getByText("Then ").waitFor({ timeout: WAIT })
        await lip.tap({ timeout: WAIT })
        await field.waitFor({ timeout: WAIT })
        check(
          (await field.inputValue()) === "A comment in progress",
          "editing the document keeps the message being written",
        )
      }
      await page.close()
    }
  } finally {
    await phone.close()
  }
})

await step("5d. Markdown: typing stays in place and changing pages saves the last word", async (check) => {
  const lines = Array.from({ length: 60 }, (_, i) => `Stop ${i}.`)
  const doc = await publish(owner, "Trip", lines.join("\n\n"))
  await api(owner, `/api/drops/${doc.id}/comments`, {
    kind: "text",
    selector: "p",
    ox: 0,
    oy: 0,
    quote: "Stop 0.",
    body: "Which train?",
    requestId: crypto.randomUUID(),
  })
  const other = await api(owner, "/api/drops", { filename: "untitled.md", title: "Untitled doc", content: "" })
  const page = await tab(owner)
  await open(page, `/drops/${doc.id}`)
  const frame = await until(() => docFrame(page))
  await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
  await frame.locator("html[data-drop-rail=open]").waitFor({ state: "attached" })
  const line = frame.getByText("Stop 30.", { exact: true })
  await line.evaluate((el) => el.scrollIntoView({ block: "center" }))
  const before = await line.boundingBox()
  await line.click()
  await frame.locator("drop-comments .ec").waitFor({ state: "visible" })
  await page.keyboard.press("Enter")
  await page.keyboard.type("Last")
  const editor = page.locator(".drop-doc .ProseMirror")
  await editor.getByText("Last", { exact: true }).waitFor({ timeout: WAIT })
  await page.locator(".drop-doc .ProseMirror:focus").waitFor({ timeout: WAIT })
  const after = await editor.getByText("Stop 30.", { exact: true }).boundingBox()
  check(Math.abs(after.y - before.y) < 6, `the paragraph stayed at ${before.y} after typing (now ${after.y})`)
  check(Math.abs(after.x - before.x) < 6, `the text column stayed at ${before.x} after typing (now ${after.x})`)
  check(await frame.locator("dl.drop-head").isVisible(), "the document header remains available")
  check(await until(async () => (await api(owner, `/api/drops/${doc.id}`)).version === 2), "the first edit autosaved")
  await page.waitForTimeout(500)
  const saved = await editor.getByText("Stop 30.", { exact: true }).boundingBox()
  check(Math.abs(saved.x - before.x) < 6, "autosave preserved the margin for the original comment")
  await page.keyboard.type(" train")
  await page.evaluate(
    (id) => document.querySelector("#__nuxt").__vue_app__.$nuxt.$router.push(`/drops/${id}`),
    other.id,
  )
  check(await shows(page, "This document is empty."), "another document opened directly")
  check(
    (await api(owner, `/api/drops/${doc.id}`)).content.includes("Stop 30.\n\nLast train\n\nStop 31."),
    "the last word saved",
  )
  check(!(await page.locator(".drop-doc .ProseMirror").count()), "the new page has its own focus")
  const next = await docFrame(page)
  await next.locator("html[data-drop-editable]").waitFor({ state: "attached" })
  await next.locator(".empty-document").click()
  await next.locator("drop-comments .ec").waitFor({ state: "visible" })
  await page.keyboard.type("Begin here")
  await commentMode(page).click()
  await listField(page).waitFor({ timeout: WAIT })
  check(await saves(other, "Begin here"), "an empty page saves typing even when immediately commenting")
  await page.close()
})

function listField(page) {
  return page.locator("[data-slot=comment-panel]").getByRole("textbox")
}
function saves(doc, text) {
  return until(async () => (await api(owner, `/api/drops/${doc.id}`)).content.trim() === text)
}

async function delayTyping(page, doc) {
  const ready = Promise.withResolvers()
  await page.route(`**/drops/${doc.id}/edit`, async (route) => {
    await ready.promise
    await route.continue()
  })
  await open(page, `/drops/${doc.id}`)
  const frame = await until(() => docFrame(page))
  await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
  const line = frame.locator("article > p").first()
  await line.click()
  await frame.locator("drop-comments .ec").waitFor({ state: "visible" })
  return { line, connect: ready.resolve }
}

await step(
  "5e. Markdown: the preview and saved text agree after moving and deleting while connecting",
  async (check) => {
    for (const [keys, expected] of [
      [["Backspace", "Backspace", "X", "y", "z", "Shift+ArrowLeft", "Backspace", "ArrowLeft", "!"], "aX!y"],
      [["ArrowLeft", "Backspace"], "ac"],
      [["ArrowLeft", "ArrowLeft", "ArrowRight", "Delete"], "ab"],
    ]) {
      const doc = await publish(owner, "Trip", "abc")
      const page = await tab(owner)
      const { line, connect } = await delayTyping(page, doc)
      try {
        for (const key of keys) await page.keyboard.press(key)
        check(
          await until(async () => (await line.innerText()) === expected, 3000),
          `${keys.join(" ")} previewed ${await line.innerText()}, expected ${expected}`,
        )
        await commentMode(page).click()
      } finally {
        connect()
      }
      await listField(page).waitFor({ timeout: WAIT })
      check(await saves(doc, `# Trip\n\n${expected}`), `${keys.join(" ")} saved ${expected}`)
      await page.close()
    }
  },
)

await step("5e2. Markdown: a line jump defers deletion until sync", async (check) => {
  const doc = await publish(owner, "Trip", "abc")
  const page = await tab(owner)
  const { line, connect } = await delayTyping(page, doc)
  try {
    await page.keyboard.press("Home")
    await page.keyboard.press("Delete")
    await commentMode(page).click()
    check((await line.innerText()) === "abc", "the preview does not cut at the original caret")
  } finally {
    connect()
  }
  await listField(page).waitFor({ timeout: WAIT })
  check(await saves(doc, "# Trip\n\nbc"), "the editor deletes at the moved caret")
  await page.close()
})

await step("5f. Markdown: navigation stops if the clicked paragraph changed before sync", async (check) => {
  const doc = await publish(owner, "Trip", "Original paragraph.")
  const other = await publish(owner, "Next", "Next page.")
  const page = await tab(owner)
  const { line, connect } = await delayTyping(page, doc)
  try {
    await page.keyboard.type("Unplaced")
    await line.evaluate((el) => el.prepend("Stale "))
    await page.evaluate((id) => {
      window.pendingRoute = document.querySelector("#__nuxt").__vue_app__.$nuxt.$router.push(`/drops/${id}`)
    }, other.id)
  } finally {
    connect()
  }
  await page.evaluate(async () => {
    await window.pendingRoute
  })
  check(new URL(page.url()).pathname === `/drops/${doc.id}`, "the original document stays open")
  check(await page.getByRole("button", { name: "Copy text", exact: true }).isVisible(), "the typed word can be copied")
  check((await api(owner, `/api/drops/${doc.id}`)).version === 1, "the failed insertion did not publish")
  await page.close()
})

await step("5g. Markdown: composition completes before typing moves to the editor", async (check) => {
  const doc = await publish(owner, "Trip", "abc")
  const page = await tab(owner)
  const { connect } = await delayTyping(page, doc)
  const input = page.getByRole("textbox", { name: "Document text" })
  const session = await page.context().newCDPSession(page)
  try {
    await page.keyboard.type(" ")
    await session.send("Input.imeSetComposition", { text: "とう", selectionStart: 2, selectionEnd: 2 })
  } finally {
    connect()
  }
  await page.locator(".drop-doc .ProseMirror").waitFor({ state: "attached" })
  check(await input.evaluate((el) => el === document.activeElement), "composition keeps focus")
  await session.send("Input.insertText", { text: "東" })
  await page.locator(".drop-doc .ProseMirror:focus").waitFor({ timeout: WAIT })
  await commentMode(page).click()
  await listField(page).waitFor({ timeout: WAIT })
  check(await saves(doc, "# Trip\n\nabc 東"), "only the committed word was saved")
  await page.close()
})

await step("5h. Markdown: a stalled connection can be cancelled from All comments", async (check) => {
  const doc = await publish(owner, "Trip", "abc")
  const page = await tab(owner)
  const { connect } = await delayTyping(page, doc)
  const copyText = page.getByRole("button", { name: "Copy text", exact: true })
  try {
    await page.keyboard.type(" recover me")
    await page.locator(BAR).getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitemcheckbox", { name: /^All comments/ }).click()
    await page.getByRole("button", { name: "Cancel edit", exact: true }).click({ timeout: 10000 })
    await copyText.waitFor({ timeout: WAIT })
  } finally {
    connect()
  }
  await commentMode(page).click({ timeout: 3000 })
  await page.getByRole("textbox", { name: "Comment on this item" }).waitFor({ timeout: WAIT })
  await owner.grantPermissions(["clipboard-read", "clipboard-write"], { origin: origin.origin })
  await copyText.click()
  check(
    await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === " recover me", 3000),
    "the unsaved text can be recovered while commenting",
  )
  check((await api(owner, `/api/drops/${doc.id}`)).version === 1, "late sync did not apply cancelled typing")
  await page.close()
})

await step("5i. Markdown: erasing all pending typing keeps focus in Comments", async (check) => {
  const doc = await publish(owner, "Trip", "abc")
  const page = await tab(owner)
  const { connect } = await delayTyping(page, doc)
  const field = page.getByRole("textbox", { name: "Comment on this item" })
  const response = page.waitForResponse(`**/drops/${doc.id}/edit`)
  try {
    await page.keyboard.type("X")
    await page.keyboard.press("Backspace")
    await commentMode(page).click()
    await field.waitFor({ timeout: WAIT })
    await field.fill("Hello")
  } finally {
    connect()
  }
  await response
  await page.waitForTimeout(500)
  check(
    await field.evaluate((el) => el.contains(document.activeElement)),
    "the late response left the composer focused",
  )
  check(!(await page.locator(".drop-doc .ProseMirror").count()), "the empty edit stayed closed")
  await page.close()
})

await step("5j. Markdown: selected text is commented on and formatted without leaving it", async (check) => {
  const doc = await publish(owner, "Trip", "First stop is Rome.\n\nFirst stop is Rome.\n\nSecond stop.")
  const page = await tab(owner)
  await open(page, `/drops/${doc.id}`)
  const frame = await until(() => docFrame(page))
  await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
  const line = frame.getByText("First stop is Rome.", { exact: true }).nth(1)
  const before = await line.boundingBox()
  await line.dblclick({ position: { x: 5, y: 8 } })
  const bar = page.locator("[data-slot=comment-selection-bar]:visible").first()
  await bar.getByRole("button", { name: "Bold", exact: true }).click({ timeout: WAIT })
  const editor = page.locator(".drop-doc .ProseMirror")
  await editor.locator("strong", { hasText: /^First$/ }).waitFor({ timeout: WAIT })
  const after = await editor.locator("p").nth(1).boundingBox()
  check(Math.abs(after.y - before.y) < 2, `the paragraph stayed at ${before.y} (now ${after.y})`)
  check(
    await saves(doc, "# Trip\n\nFirst stop is Rome.\n\n**First** stop is Rome.\n\nSecond stop."),
    "Bold applies to the selected occurrence",
  )

  await editor.getByText("Second stop.", { exact: true }).dblclick({ position: { x: 5, y: 8 } })
  await bar.getByRole("button", { name: "Comment", exact: true }).first().click({ timeout: WAIT })
  await page.locator("textarea:focus").waitFor({ timeout: WAIT })
  check(!(await bar.isVisible()), "the bar gives way to the comment")
  await page.keyboard.type("Which one?")
  await page.keyboard.press("Enter")
  check(
    await until(async () =>
      (await api(owner, `/api/drops/${doc.id}/comments`)).some(
        ({ body, quote, version }) => body === "Which one?" && quote === "Second" && version === 2,
      ),
    ),
    "the comment keeps the selected words",
  )
  await page.locator(".drop-doc .ProseMirror:focus").waitFor({ timeout: WAIT })
  await page.getByRole("button", { name: "Sidebar", exact: true }).click()
  await page.getByText("All comments", { exact: true }).last().click({ timeout: WAIT })
  await page.getByText("Which one?").first().waitFor({ timeout: WAIT })
  check(!(await page.getByText("Detached", { exact: true }).count()), "the comment is still on its text")
  check(await editor.isVisible(), "the editor stays open")
  await editor.getByText("Second stop.", { exact: true }).click({ position: { x: 110, y: 8 } })
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.press("Backspace")
  await page.getByText("Detached", { exact: true }).first().waitFor({ timeout: WAIT })
  await page.close()
})

await step("5k. Markdown: a published comment follows its paragraph across reloads", async (check) => {
  const doc = await publish(owner, "Trip", "Same stop.\n\nSame stop.\n\nSame stop.")
  const path = `/api/drops/${doc.id}/comments`
  await api(owner, path, {
    kind: "text",
    selector: "article > p:nth-of-type(2)",
    quote: "Same",
    ox: 0,
    oy: 0,
    body: "Which stop?",
    requestId: crypto.randomUUID(),
  })
  const page = await tab(owner)
  const edit = async (occurrence) => {
    await open(page, `/drops/${doc.id}`)
    await page.locator(BAR).getByRole("button", { name: "More", exact: true }).press("Enter")
    await page.getByRole("menuitem", { name: "Edit document", exact: true }).press("Enter")
    const editor = page.locator(".drop-doc .ProseMirror:focus")
    await editor.waitFor({ timeout: WAIT })
    // Focus and comment loading are independent. Check the actual occurrence before changing the document.
    await page.waitForFunction(
      (n) => {
        const [range] = CSS.highlights.get("vh-comment") ?? []
        const paragraph = document.querySelector(`.drop-doc .ProseMirror > p:nth-of-type(${n})`)
        return paragraph && range?.toString() === "Same" && paragraph.contains(range.startContainer)
      },
      occurrence,
      { timeout: WAIT },
    )
    return editor.locator(":scope > p").nth(occurrence - 1)
  }
  const second = await edit(2)
  await second.evaluate((paragraph) => {
    const { editor } = paragraph.parentElement
    const start = editor.view.posAtDOM(paragraph, 0) - 1
    editor.view.dispatch(editor.state.tr.insert(start, editor.state.doc.nodeAt(start)))
  })
  check(
    await until(async () => (await api(owner, path))[0]?.selector.endsWith("p:nth-of-type(3)")),
    "published selector moved",
  )
  const third = await edit(3)
  await third.evaluate((paragraph) => {
    const { editor } = paragraph.parentElement
    const start = editor.view.posAtDOM(paragraph, 0) - 1
    editor.view.dispatch(editor.state.tr.delete(start, start + editor.state.doc.nodeAt(start).nodeSize))
  })
  check(
    await until(async () => (await api(owner, path))[0]?.detached),
    "deleted occurrence stays detached after publication",
  )
  await page.close()
})

/** The frame the doc renders in, or null. */
async function docFrame(page) {
  for (const frame of page.frames().slice(1))
    if (await frame.evaluate(() => Boolean(document.querySelector("main > article.typeset"))).catch(() => false))
      return frame
  return null
}
/** Tags the doc's frame once it holds the doc: the viewer loads the doc's runtime after the page hydrates. */
const markDocFrame = (page) => until(async () => (await docFrame(page))?.evaluate(() => (window.__mark = 1)))

/** A tall HTML page of sections with ids, so the new version has an element to scroll back to. */
const htmlPage = (marker) =>
  `<!doctype html><html><body style="margin:0;font:16px sans-serif"><p>${marker}</p>${Array.from(
    { length: 40 },
    (_, n) => `<section id="part-${n}" style="height:400px">Part ${n}</section>`,
  ).join("")}</body></html>`
/** Counts, at every animation frame, how few of the drop's frames are in view; `fewest` stops and reads it. */
const countFrames = (page, title) =>
  page.evaluate((title) => {
    window.__fewest = Infinity
    const count = () => {
      const shown = [...document.querySelectorAll(`iframe[title="${CSS.escape(title)}"]`)].filter((frame) => {
        const box = frame.getBoundingClientRect()
        const style = getComputedStyle(frame)
        return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && Number(style.opacity) > 0
      })
      window.__fewest = Math.min(window.__fewest, shown.length)
      window.__counting = requestAnimationFrame(count)
    }
    count()
  }, title)
const fewest = (page) =>
  page.evaluate(() => {
    cancelAnimationFrame(window.__counting)
    return window.__fewest
  })
/** The frame whose page holds `text`. */
const frameWith = async (page, text) => {
  for (const frame of page.frames().slice(1))
    if (await frame.evaluate((wanted) => document.body?.innerText.includes(wanted), text).catch(() => false))
      return frame
  return null
}

await step("6. Markdown: the doc's frame takes v4 in place and marks what changed", async (check) => {
  const V4 = "The fourth version, patched into the open doc."
  const { viewers, next } = await openReaders(V1)
  for (const { page, who } of viewers) {
    await mark(page)
    check(await markDocFrame(page), `${who}: the doc's frame holds the doc`)
  }
  await next(V4)
  for (const { page, who } of viewers) {
    check(await shows(page, V4), `${who}: v4 shows`)
    checkKept(check, await kept(page), who)
    const frame = await docFrame(page)
    check((await frame?.evaluate(() => window.__mark)) === 1, `${who}: the doc's frame kept its document`)
    check(
      (await frame?.evaluate(() => document.querySelectorAll(".drop-changed").length)) >= 1,
      `${who}: the changed paragraph is marked`,
    )
    await shot(page, `6-${who.replace(/\W+/g, "-")}`)
  }
})

await step("7. Markdown: a comment written and put away survives a new version", async (check) => {
  await freshReaders()
  const page = writer
  await mark(page)
  if ((await commentMode(page).getAttribute("aria-pressed")) !== "true") await commentMode(page).click()
  const box = await page.locator("iframe").first().boundingBox()
  assert.ok(box, "the doc's frame is on the page")
  await page.mouse.click(box.x + box.width / 2, box.y + 200)
  await newComment(page).waitFor({ timeout: WAIT })
  const draft = "Unsent, put away before the fourth version"
  await newComment(page).fill(draft)
  await page.keyboard.press("Escape")
  if ((await commentMode(page).getAttribute("aria-pressed")) === "true") await commentMode(page).click()
  await publish(owner, "Live plan", "The fourth version came while a draft was put away.", doc.id)
  check(await shows(page, "The fourth version came"), "v4 shows")
  checkKept(check, await kept(page), "/drops")
  await commentMode(page).click()
  const line = await page
    .frameLocator('iframe[title="Live plan"]:not([inert])')
    .getByText("The fourth version came")
    .boundingBox()
  assert.ok(line, "v4's paragraph is on the page")
  await page.mouse.click(line.x + 40, line.y + line.height / 2)
  const back = await newComment(page)
    .inputValue({ timeout: 5000 })
    .catch(() => "")
  check(back === draft, `the draft is still in the composer (found "${back}")`)
  await shot(page, "7-draft")
  await page.keyboard.press("Escape")
})

await step(
  "8. Image: each version swaps the picture into the same frame and element, two at once too",
  async (check) => {
    await freshReaders()
    const image = await upload(owner, "swatch.png", "image/png", png(64, 48, [220, 30, 30]))
    const frameOf = async (page) => {
      for (const frame of page.frames()) if (await frame.$("img[data-drop-page-image]").catch(() => null)) return frame
      return null
    }
    const width = async (page) =>
      (await frameOf(page))?.evaluate(() => document.querySelector("img[data-drop-page-image]").naturalWidth)
    const same = async (page) =>
      (await frameOf(page))?.evaluate(
        () => window.__mark === 1 && document.querySelector("img[data-drop-page-image]").__mark === 1,
      )
    await both(async ({ page, path, who }) => {
      await open(page, `${path.split("/").slice(0, -1).join("/")}/${image.id}`)
      check(await until(() => frameOf(page)), `${who}: the image shows`)
      await (
        await frameOf(page)
      ).evaluate(() => {
        window.__mark = 1
        document.querySelector("img[data-drop-page-image]").__mark = 1
      })
      await mark(page)
    })
    await upload(owner, "swatch.png", "image/png", png(80, 60, [30, 160, 60]), image.id)
    await both(async ({ page, who }) => {
      check(await until(async () => (await width(page)) === 80), `${who}: v2's picture shows`)
      check(await same(page), `${who}: v2 is in v1's frame and image element`)
    })
    await upload(owner, "swatch.png", "image/png", png(96, 72, [30, 60, 200]), image.id)
    await upload(owner, "swatch.png", "image/png", png(112, 84, [200, 160, 30]), image.id)
    await both(async ({ page, who }) => {
      check(await until(async () => (await width(page)) === 112), `${who}: v4, published right after v3, shows`)
      check(await same(page), `${who}: v4 is still in v1's frame and image element`)
      checkKept(check, await kept(page), who)
      await shot(page, `8-${who.replace(/\W+/g, "-")}`)
    })
  },
)

await step("9. Video: v2 keeps the time, and a playing video keeps playing", async (check) => {
  await freshReaders()
  const clip = await upload(owner, "clip.webm", "video/webm", await webm(30))
  const state = (page) =>
    page.evaluate(() => {
      const video = document.querySelector("video")
      return {
        src: video.currentSrc,
        time: video.currentTime,
        paused: video.paused,
        ready: video.readyState,
        duration: video.duration,
        same: video.__mark === 1,
      }
    })
  const swappedTo = (page, duration) =>
    until(async () => (await state(page)).ready >= 1 && Math.abs((await state(page)).duration - duration) < 0.5)
  await both(async ({ page, path, who }) => {
    await open(page, `${path.split("/").slice(0, -1).join("/")}/${clip.id}`)
    await page.locator("video").waitFor({ timeout: WAIT })
    check(await until(async () => (await state(page)).ready >= 1), `${who}: the clip loads`)
    await page.evaluate(() => {
      const video = document.querySelector("video")
      video.__mark = 1
      video.pause()
      video.currentTime = 12
    })
    check(await until(async () => Math.abs((await state(page)).time - 12) < 0.5), `${who}: the clip is at 12 s`)
    await mark(page)
  })
  await upload(owner, "clip.webm", "video/webm", await webm(31), clip.id)
  await both(async ({ page, who }) => {
    check(await swappedTo(page, 31), `${who}: v2's clip loads`)
    const now = await state(page)
    check(now.same, `${who}: the same video element`)
    check(Math.abs(now.time - 12) < 1, `${who}: still at 12 s, not ${now.time}`)
    check(now.paused, `${who}: still paused`)
    checkKept(check, await kept(page), who)
  })
  await writer.evaluate(() => {
    const video = document.querySelector("video")
    video.muted = true
    return video.play()
  })
  const before = (await state(writer)).time
  await upload(owner, "clip.webm", "video/webm", await webm(32), clip.id)
  check(await swappedTo(writer, 32), "/drops: v3's clip loads")
  const playing = await state(writer)
  check(
    !playing.paused && playing.time >= before - 1,
    `/drops: still playing from about ${before.toFixed(1)} s (at ${playing.time.toFixed(1)} s, paused ${playing.paused})`,
  )
  await shot(writer, "9-video")
})

await step("10. PDF: v2 keeps the page and the zoom", async (check) => {
  await freshReaders()
  const file = await upload(owner, "plan.pdf", "application/pdf", pdf(3, "First"))
  const pageBox = (page) => page.getByRole("textbox", { name: "Page" })
  const percent = (page) => page.getByRole("button", { name: /^\d+%$/ })
  await both(async ({ page, path }) => {
    await open(page, `${path.split("/").slice(0, -1).join("/")}/${file.id}`)
    await pageBox(page).waitFor({ timeout: WAIT })
    await pageBox(page).fill("2")
    await pageBox(page).press("Enter")
    await page.getByRole("button", { name: "Zoom in" }).click()
    await page.waitForTimeout(500)
    await page.evaluate(() => (document.querySelector(".pdf-pane").__mark = 1))
    await mark(page)
  })
  const was = await percent(reader).textContent()
  await upload(owner, "plan.pdf", "application/pdf", pdf(4, "Second"), file.id)
  await both(async ({ page, who }) => {
    check(await until(async () => (await page.getByText("/ 4").count()) > 0), `${who}: v2's four pages show`)
    await page.waitForTimeout(1000)
    check((await pageBox(page).inputValue()) === "2", `${who}: still on page 2 (${await pageBox(page).inputValue()})`)
    check(
      (await percent(page).textContent()) === was,
      `${who}: still zoomed to ${was} (${await percent(page).textContent()})`,
    )
    check(await page.evaluate(() => document.querySelector(".pdf-pane")?.__mark === 1), `${who}: the same PDF pane`)
    checkKept(check, await kept(page), who)
  })
  await shot(reader, "10-pdf")
})

await step("11. Board: v2 keeps the camera", async (check) => {
  await freshReaders()
  const RED = [255, 0, 0]
  const BLUE = [0, 0, 255]
  const drawing = await upload(owner, "board.excalidraw", "application/json", board(rectangle("a", "a0", 0, "#ff0000")))
  const { version } = await api(owner, `/api/drops/${drawing.id}`)
  const boxes = {}
  await both(async ({ page, path, who }) => {
    await open(page, `${path.split("/").slice(0, -1).join("/")}/${drawing.id}`)
    check(await until(() => colorBox(page, RED)), `${who}: the board shows its rectangle`)
    await page.getByRole("button", { name: "Zoom in" }).click()
    await page.mouse.move(700, 300)
    await page.mouse.wheel(0, 60)
    await page.waitForTimeout(600)
    boxes[who] = await colorBox(page, RED)
    await page.evaluate(() => (document.querySelector(".excalidraw").__mark = 1))
    await mark(page)
  })
  const snapshot = `**/api/drops/${drawing.id}/board?*`
  let reading = false
  const release = Promise.withResolvers()
  const passed = Promise.withResolvers()
  const hold = async (route) => {
    if (new URL(route.request().url()).searchParams.get("v") === String(version)) return route.continue()
    reading = true
    await release.promise
    await route.continue().finally(passed.resolve)
  }
  await writer.route(snapshot, hold)
  const canvas = writer.locator(".board canvas.interactive").first()
  await canvas.evaluate((el) => {
    el.addEventListener("pointerdown", () => (window.__boardPointerDown = true))
  })
  const box = await canvas.boundingBox()
  assert.ok(box, "the outgoing canvas is visible")
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const draw = writer.getByRole("radio", { name: "Draw" })
  await writer.locator("label", { has: draw }).click()
  assert.ok(await until(() => draw.isChecked()), "the owner picks Draw")
  await writer.mouse.move(centerX, centerY)
  await writer.mouse.down()
  try {
    await upload(
      owner,
      "board.excalidraw",
      "application/json",
      board(rectangle("a", "a0", 0, "#ff0000"), rectangle("b", "a1", 260, "#0000ff")),
      drawing.id,
    )
    await writer.waitForTimeout(HOLD_MS)
    check(!reading, "v2 waits while the owner is drawing")
    const saved = writer.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === `/api/drops/${drawing.id}/board` &&
        request.postDataJSON().elements.some((element) => element.type === "freedraw"),
    )
    await writer.mouse.move(centerX + 40, centerY + 40, { steps: 4 })
    await writer.mouse.up()
    await saved
    assert.ok(await until(() => reading), "the owner's new snapshot request is held")
    const intercepts = await canvas.evaluate((el, point) => document.elementFromPoint(point.x, point.y) === el, {
      x: centerX,
      y: centerY,
    })
    check(!intercepts, "the outgoing canvas is not a pointer target")
    await writer.evaluate(() => (window.__boardPointerDown = false))
    await writer.mouse.move(centerX, centerY)
    await writer.mouse.down()
    await writer.mouse.move(centerX + 40, centerY + 40, { steps: 4 })
    await writer.mouse.up()
    check(!(await writer.evaluate(() => window.__boardPointerDown)), "drawing input cannot reach the outgoing canvas")
  } finally {
    release.resolve()
    if (reading) await passed.promise
    await writer.unroute(snapshot, hold)
  }
  await both(async ({ page, who }) => {
    check(await until(() => colorBox(page, BLUE)), `${who}: v2's second rectangle shows`)
    const after = await colorBox(page, RED)
    check(
      sameBox(boxes[who], after),
      `${who}: the first rectangle stays put ${JSON.stringify(boxes[who])} -> ${JSON.stringify(after)}`,
    )
    check(await page.evaluate(() => document.querySelector(".excalidraw")?.__mark === 1), `${who}: the same canvas`)
    checkKept(check, await kept(page), who)
    await shot(page, `11-${who.replace(/\W+/g, "-")}`)
  })
})

await step(
  "12. HTML: v2 swaps in under the open page, at the same scroll, with a frame always in view",
  async (check) => {
    const H1 = "The page's first version."
    const H2 = "The page's second version."
    const html = await api(owner, "/api/drops", { filename: "page.html", title: "Live page", content: htmlPage(H1) })
    await api(owner, `/api/drops/${html.id}`, { share: "public_comment" }, "PATCH")
    await freshReaders()
    const page = reader
    await open(page, `/d/${html.id}`)
    check(await shows(page, H1), "v1 shows")
    const first = await frameWith(page, H1)
    assert.ok(first, "v1's frame is on the page")
    const scrolled = await first.evaluate(() => {
      scrollTo(0, 2345)
      return scrollY
    })
    await mark(page)
    await countFrames(page, "Live page")

    await api(owner, "/api/drops", {
      filename: "page.html",
      title: "Live page",
      content: htmlPage(H2),
      supersedes: html.id,
    })
    check(await shows(page, H2), "v2 shows without a reload")
    check(
      await until(async () => (await page.locator('iframe[title="Live page"]').count()) === 1),
      "v1's frame is discarded",
    )
    const least = await fewest(page)
    check(least >= 1, `a frame was in view at every animation frame (fewest: ${least})`)
    const second = await frameWith(page, H2)
    const y = second ? await second.evaluate(() => scrollY) : -1
    check(Math.abs(y - scrolled) <= 4, `v2 opens where v1 was scrolled (${scrolled}px, now ${y}px)`)
    checkKept(check, await kept(page), "public link")
    await shot(page, "12-html")
  },
)

await step("12b. HTML: the edits of Design mode stay on a working page until a confirmed reset", async (check) => {
  const design = (marker) => `<!doctype html><html><body style="margin:0;font:16px sans-serif">
    <div id="row" style="display:flex;gap:10px;padding:10px">${["One", "Two", "Three"]
      .map((word) => `<div style="width:200px;height:80px;background:#ddd">${word}</div>`)
      .join("")}</div>
    <button onclick="menu.hidden = !menu.hidden">Open menu</button><p id="menu" hidden>The menu</p><input>
    <p>${marker}</p></body></html>`
  const D1 = "The design as published."
  const D2 = "The design, published again."
  const file = { filename: "design.html", title: "Live design" }
  const drop = await api(owner, "/api/drops", { ...file, content: design(D1) })
  const page = await tab(owner)
  await open(page, `/drops/${drop.id}`)
  check(await shows(page, D1), "v1 shows")
  const frame = await frameWith(page, D1)
  assert.ok(frame, "v1's frame is on the page")
  const order = () =>
    frame.evaluate(() => Array.from(document.querySelectorAll("#row > div"), (box) => box.textContent).join(" "))
  const reset = page.getByRole("button", { name: "Reset design" })
  const tools = page.getByRole("group", { name: "Design mode" })

  await page.keyboard.press("m")
  await tools.waitFor({ timeout: WAIT })
  check((await reset.count()) === 0, "there is nothing to reset before an edit")
  const from = await frame.getByText("One", { exact: true }).boundingBox()
  const to = await frame.getByText("Three", { exact: true }).boundingBox()
  await page.mouse.move(from.x + 100, from.y + 40)
  await page.mouse.down()
  await page.mouse.move(to.x + 180, to.y + 40, { steps: 8 })
  await page.mouse.up()
  await reset.waitFor({ timeout: WAIT })
  await shot(page, "12b-design")

  await tools.getByRole("button", { name: "Close" }).click()
  await tools.waitFor({ state: "detached", timeout: WAIT })
  await frame.getByRole("button", { name: "Open menu" }).click()
  await frame.getByRole("textbox").fill("typed")
  check((await order()) === "Two Three One", "the edit stays after Design mode closes")
  check(await frame.getByText("The menu").isVisible(), "the page's own button works")

  await api(owner, "/api/drops", { ...file, content: design(D2), supersedes: drop.id })
  const notice = page.getByText("v2 published").first()
  check(await until(() => notice.isVisible()), "the reviewer hears of v2")
  // The pointer of the top page is still where it closed Design mode, on the pill: a notice there would stay as hovered.
  const [pill, note] = await Promise.all([page.locator(BAR).boundingBox(), notice.locator("xpath=..").boundingBox()])
  check(note.y + note.height <= pill.y, "the notice sits above the pill")
  await shot(page, "12b-notice")
  await notice.waitFor({ state: "detached", timeout: WAIT })
  check((await order()) === "Two Three One", "v2 waits while the edits aren't sent")

  await reset.click()
  const dialog = page.getByRole("dialog", { name: "Reset the design?" })
  await dialog.waitFor({ timeout: WAIT })
  await shot(page, "12b-confirm")
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await dialog.waitFor({ state: "detached", timeout: WAIT })
  check((await order()) === "Two Three One", "cancelling keeps the edits")

  await reset.click()
  await dialog.getByRole("button", { name: "Reset design" }).click()
  await reset.waitFor({ state: "detached", timeout: WAIT })
  check(await shows(page, D2), "v2 shows once the design is reset")
  const next = await frameWith(page, D2)
  check((await next?.locator("#row > div").first().textContent()) === "One", "the page is as published")
  await shot(page, "12b-reset")
})

await step("13. App: v2 swaps in on the page the reader navigated to, keeping ?path= and the scroll", async (check) => {
  const A1 = "The app's guide, first version."
  const A2 = "The app's guide, second version."
  const home = `<!doctype html><html><body><p>The app's home.</p><a href="guide.html">Open the guide</a></body></html>`
  const app = await api(owner, "/api/apps", {
    name: "Live app",
    files: { "index.html": home, "guide.html": htmlPage(A1) },
  })
  const { title, contentGrant } = await api(owner, `/api/drops/${app.id}`)
  const page = await tab(owner)
  await open(page, `/drops/${app.id}`)
  check(await shows(page, "The app's home."), "the app opens on its home page")
  await (await frameWith(page, "The app's home."))?.click("a")
  check(await shows(page, A1), "the link opens the guide inside the app")
  const path = await until(() => new URL(page.url()).searchParams.get("path"))
  check(path, "the address names the guide in ?path=")
  // On a content origin the link loads the guide in a second frame that swaps in; read v1 once that swap is done.
  check(
    await until(async () => (await page.locator(`iframe[title=${JSON.stringify(title)}]`).count()) === 1),
    "the guide's frame swaps in",
  )
  const first = await frameWith(page, A1)
  assert.ok(first, "the guide's frame is on the page")
  const scrolled = await first.evaluate(() => {
    scrollTo(0, 2345)
    return scrollY
  })
  await mark(page)
  await countFrames(page, title)

  const feed = new URL("/__live-versions-feed", origin).href
  const replacement = htmlPage(A2)
    .replace("<html>", '<html style="visibility:hidden">')
    .replace('<body style="', '<body style="visibility:visible;')
    .replace("</body>", `<iframe title="Live feed" src="${feed}"></iframe></body>`)
  const releaseFeed = Promise.withResolvers()
  let feedStarted = false
  await page.route(feed, async (route) => {
    feedStarted = true
    await releaseFeed.promise
    await route.fulfill({ contentType: "text/html", body: "Live feed" })
  })
  const publishGuide = () => api(owner, "/api/apps", { id: app.id, files: { "guide.html": replacement } })

  // With an origin per drop, the app's pages aren't in the drop's JSON: the frame reads each page on its own origin.
  if (contentGrant) {
    let reading = false
    const release = Promise.withResolvers()
    const passed = Promise.withResolvers()
    const hold = async (route) => {
      if (route.request().headers()["x-drop-read"] !== "page") return route.continue()
      reading = true
      await release.promise
      await route.continue().finally(passed.resolve)
    }
    await page.route("**/guide.html", hold)
    try {
      await publishGuide()
      check(await until(() => reading), "v2's guide read is held")
      await page.waitForTimeout(7000)
      const element = await first.frameElement().catch(() => null)
      check(
        await element?.evaluate(
          (el) => el.isConnected && getComputedStyle(el).zIndex === "1" && getComputedStyle(el).opacity === "1",
        ),
        "v1's guide stays on top while the replacement host is blank",
      )
    } finally {
      release.resolve()
      if (reading) await passed.promise
      await page.unroute("**/guide.html", hold)
    }
  } else {
    await publishGuide()
  }
  try {
    check(await until(() => feedStarted), "the replacement starts reading its embedded feed")
    check(
      await until(() => first.isDetached(), 7000),
      "v2 replaces the outgoing document before its embedded feed answers",
    )
  } finally {
    releaseFeed.resolve()
  }
  check(await shows(page, A2), "v2's guide shows without a reload")
  check(
    await until(async () => (await page.locator(`iframe[title=${JSON.stringify(title)}]`).count()) === 1),
    "v1's guide is discarded",
  )
  check(new URL(page.url()).searchParams.get("path") === path, `?path= still names the guide (${page.url()})`)
  const least = await fewest(page)
  check(least >= 1, `a frame was in view at every animation frame (fewest: ${least})`)
  const second = await frameWith(page, A2)
  const y = second ? await second.evaluate(() => scrollY) : -1
  check(Math.abs(y - scrolled) <= 4, `v2 opens where v1 was scrolled (${scrolled}px, now ${y}px)`)
  checkKept(check, await kept(page), "/drops")
  await shot(page, "13-app")
  await page.close()
})

await step("14. Prototype canvas: v2 opens at the camera v1 was at, set before it shows", async (check) => {
  const section = (id, text) =>
    `<section id="${id}" data-variant="${id}"><div style="height:600px;font:32px sans-serif">${text}</div></section>`
  const prototype = (second) =>
    `<!doctype html><html><body>${section("first", "The first item.")}${section("second", second)}<script src="https://drop.vitehub.dev/prototype/assets/picker.js"></script></body></html>`
  const P1 = "The second item, first version."
  const P2 = "The second item, second version."
  const drop = await api(owner, "/api/drops", { filename: "canvas.html", title: "Live canvas", content: prototype(P1) })
  const page = await tab(owner)
  // Every frame notes the messages Drop sends it, to check the camera came before the frame was shown.
  await page.addInitScript(() => {
    if (window === top) return
    window.__heard = []
    const listen = () =>
      addEventListener("message", (event) => {
        const m = event.data
        if (m?.__drop) window.__heard.push(m.type === "picker" ? `picker:${m.do}` : m.type)
      })
    listen()
    // A content-origin host writes the page with document.open(), which drops every listener on the window.
    const { value: openDocument } = Object.getOwnPropertyDescriptor(Document.prototype, "open")
    Document.prototype.open = function (...args) {
      const opened = Reflect.apply(openDocument, this, args)
      listen()
      return opened
    }
  })
  await open(page, `/drops/${drop.id}#@first,200,150,150z,v1`)
  check(await shows(page, P1), "v1 shows")
  const viewOn = (version) => {
    const hash = decodeURIComponent(new URL(page.url()).hash)
    return hash.endsWith(`,v${version}`) ? hash.slice(0, -`,v${version}`.length) : null
  }
  check(await until(() => page.getByRole("button", { name: "Zoom, 150%" }).isVisible()), "v1's canvas takes the camera")
  const before = await until(() => viewOn(1))
  check(before, `the camera is in the address (${page.url()})`)
  await mark(page)
  await countFrames(page, "Live canvas")

  await api(owner, "/api/drops", {
    filename: "canvas.html",
    title: "Live canvas",
    content: prototype(P2),
    supersedes: drop.id,
  })
  check(await shows(page, P2), "v2 shows without a reload")
  check(
    await until(async () => (await page.locator('iframe[title="Live canvas"]').count()) === 1),
    "v1's frame is discarded",
  )
  const least = await fewest(page)
  check(least >= 1, `a frame was in view at every animation frame (fewest: ${least})`)
  const after = await until(() => viewOn(2), 5000)
  check(after === before, `v2 keeps v1's camera (${before} -> ${after})`)
  const heard = await (await frameWith(page, P2))?.evaluate(() => window.__heard ?? null)
  check(
    Array.isArray(heard) && heard.includes("picker:view") && heard.indexOf("picker:view") < heard.indexOf("settle"),
    `the camera reached v2 before it settled (${JSON.stringify(heard)})`,
  )
  checkKept(check, await kept(page), "/drops")
  await shot(page, "14-canvas")
  await page.close()
})

await step(
  "15. Markdown: a version that adds a poll swaps in a new frame smoothly, at the same place",
  async (check) => {
    const parts = Array.from({ length: 30 }, (_, n) => `## Part ${n}\n\nPart ${n} of the long doc, before the poll.`)
    const poll = "\n\n::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::"
    const D1 = parts.join("\n\n")
    const doc = await publish(owner, "Live poll", D1)
    const page = await tab(guest)
    await open(page, `/d/${doc.id}`)
    check(await shows(page, "Part 29 of the long doc"), "v1 shows")
    const first = await docFrame(page)
    assert.ok(first, "the doc's frame is on the page")
    const read = () =>
      docFrame(page).then((frame) =>
        frame?.evaluate(() => document.getElementById("part-20")?.getBoundingClientRect().top ?? null),
      )
    await first.evaluate(() =>
      scrollTo({
        top: document.getElementById("part-20").getBoundingClientRect().top + scrollY - 100,
        behavior: "instant",
      }),
    )
    const top = await read()
    await first.evaluate(() => (window.__mark = 1))
    await mark(page)
    await countFrames(page, "Live poll")

    await publish(owner, "Live poll", [...parts.slice(0, -1), poll, parts.at(-1)].join("\n\n"), doc.id)
    check(
      await until(async () => (await (await docFrame(page))?.locator('[data-question="layout"]').count()) === 1),
      "v2's poll shows in the document without a reload",
    )
    check(
      await until(async () => (await page.locator('iframe[title="Live poll"]').count()) === 1),
      "v1's frame is discarded",
    )
    const least = await fewest(page)
    check(least >= 1, `a frame was in view at every animation frame (fewest: ${least})`)
    check((await (await docFrame(page))?.evaluate(() => window.__mark)) !== 1, "v2 is a new frame, not a morph")
    const now = await read()
    check(top !== null && now !== null && Math.abs(now - top) <= 4, `Part 20 stays put (${top}px, now ${now}px)`)
    checkKept(check, await kept(page), "public link")
    await shot(page, "15-poll")
    await page.close()
  },
)

await step("16. Two versions published back to back: the doc and an HTML page end on the second", async (check) => {
  const { viewers, next } = await openReaders(V1)
  for (const { page, who } of viewers) {
    await mark(page)
    check(await markDocFrame(page), `${who}: the doc's frame holds the doc`)
  }
  const B1 = "The doc's second version, published first."
  const B2 = "The doc's third version, published right after."
  await next(B1)
  await next(B2)
  for (const { page, who } of viewers) {
    check(await shows(page, B2), `${who}: the third version shows`)
    check(!(await frameText(page)).includes(B1), `${who}: the second version is gone`)
    checkKept(check, await kept(page), who)
    check(
      (await (await docFrame(page))?.evaluate(() => window.__mark)) === 1,
      `${who}: the doc's frame kept its document`,
    )
  }

  const H1 = "The page's first version."
  const H2 = "The page's second version, published first."
  const H3 = "The page's third version, published right after."
  const html = await api(owner, "/api/drops", { filename: "page.html", title: "Quick page", content: htmlPage(H1) })
  await api(owner, `/api/drops/${html.id}`, { share: "public_comment" }, "PATCH")
  const page = reader
  await open(page, `/d/${html.id}`)
  check(await shows(page, H1), "v1 shows")
  const first = await frameWith(page, H1)
  assert.ok(first, "v1's frame is on the page")
  const scrolled = await first.evaluate(() => {
    scrollTo(0, 2345)
    return scrollY
  })
  await mark(page)
  await countFrames(page, "Quick page")
  const publishPage = (marker) =>
    api(owner, "/api/drops", {
      filename: "page.html",
      title: "Quick page",
      content: htmlPage(marker),
      supersedes: html.id,
    })
  await publishPage(H2)
  await publishPage(H3)
  check(await shows(page, H3), "v3 shows without a reload")
  check(
    await until(async () => (await page.locator('iframe[title="Quick page"]').count()) === 1),
    "the earlier frames are discarded",
  )
  check(!(await frameText(page)).includes(H2), "v2 is gone")
  const least = await fewest(page)
  check(least >= 1, `a frame was in view at every animation frame (fewest: ${least})`)
  const last = await frameWith(page, H3)
  const y = last ? await last.evaluate(() => scrollY) : -1
  check(Math.abs(y - scrolled) <= 4, `v3 opens where v1 was scrolled (${scrolled}px, now ${y}px)`)
  checkKept(check, await kept(page), "public link")
  await shot(page, "16-quick")
})

await step(
  "17. Markdown: readers watch an agent's draft take shape in place, can go back, and publishing ends it",
  async (check) => {
    const D1 = "The agent's first draft paragraph."
    const D2 = "The agent's second draft paragraph."
    const D3 = "Written after the guest went back."
    const FINAL = "The published second version."
    const { viewers, reader, writer } = await openReaders(V1)
    const docId = new URL(writer.url()).pathname.split("/").pop()
    const draft = (body) =>
      api(owner, `/api/drops/${docId}/draft`, { base: 1, markdown: `# Live plan\n\n${V1}\n\n${body}\n` }, "PUT")
    const notice = (page) => page.locator("[data-draft-tab]")
    for (const { page, who } of viewers) {
      check(await shows(page, V1), `${who}: v1 shows`)
      await mark(page)
      await (await docFrame(page))?.evaluate(() => (window.__mark = 1))
    }

    await draft(D1)
    for (const { page, who } of viewers) {
      check(await shows(page, D1), `${who}: the draft shows without a reload`)
      check(await until(() => notice(page).isVisible()), `${who}: the notice shows`)
      const said = await notice(page).innerText()
      check(
        /Owner\s+is writing v2/.test(said) && /Back to v1/.test(said),
        `${who}: the notice names who writes which version (${said})`,
      )
      check(
        (await commentMode(page).getAttribute("aria-pressed")) === null,
        `${who}: commenting on the page is off while the draft shows`,
      )
      const frame = await docFrame(page)
      check((await frame?.evaluate(() => window.__mark)) === 1, `${who}: the doc's frame kept its document`)
      check(
        (await frame?.evaluate(() => document.querySelectorAll(".drop-changed").length)) >= 1,
        `${who}: the new paragraph is marked`,
      )
      checkKept(check, await kept(page), who)
    }
    await shot(reader, "17-draft")

    const writingFrame = await docFrame(writer)
    await writingFrame.getByText(D1, { exact: true }).evaluate((paragraph) => {
      const range = document.createRange()
      range.selectNodeContents(paragraph)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      paragraph.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))
    })
    await draft(D2)
    await checkHeld(check, reader, writer, D1, D2)
    check(
      (await writingFrame.evaluate(() => window.getSelection().toString())) === D1,
      "the draft selection stays intact",
    )
    await writingFrame.evaluate(() => window.getSelection().removeAllRanges())
    for (const { page, who } of viewers) {
      check(await shows(page, D2), `${who}: the next write replaces the draft in place`)
      check(!(await frameText(page)).includes(D1), `${who}: the earlier draft is gone`)
    }

    await notice(reader).getByRole("button", { name: "Back to v1" }).click()
    check(
      await until(async () => !(await frameText(reader)).includes(D2)),
      "public link: Back shows the published version",
    )
    check(await until(async () => !(await notice(reader).count())), "public link: the notice leaves with the draft")
    check(
      (await commentMode(reader).getAttribute("aria-pressed")) !== null,
      "public link: commenting is back on the published version",
    )
    await draft(D3)
    check(await shows(writer, D3), "/drops: the owner, still watching, sees the next write")
    await reader.waitForTimeout(HOLD_MS)
    check(!(await frameText(reader)).includes(D3), "public link: after Back, the next write stays away")

    await publish(owner, "Live plan", FINAL, docId)
    for (const { page, who } of viewers) {
      check(await shows(page, FINAL), `${who}: the published version shows`)
      const text = await frameText(page)
      check(![D1, D2, D3].some((line) => text.includes(line)), `${who}: no draft text is left`)
      check(await until(async () => !(await notice(page).count())), `${who}: the notice is gone`)
      check(
        (await (await docFrame(page))?.evaluate(() => window.__mark)) === 1,
        `${who}: the published version took the same frame`,
      )
      checkKept(check, await kept(page), who)
    }
    await shot(writer, "17-published")
  },
)

if (errors.length) console.log(`Page errors:\n${[...new Set(errors)].map((line) => `  ${line}`).join("\n")}`)
await step("17. Markdown: remove a pasted image-only decision message", async (check) => {
  const poll = "\n\n::poll{#layout decide}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::"
  const { writer } = await openReaders(V1, { poll })
  await openChat(writer)
  await writer.getByRole("button", { name: "Reply to: Which layout?" }).click({ timeout: WAIT })
  const field = writer.getByRole("textbox", { name: "Message" })
  await field.evaluate(
    (element, bytes) => {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([Uint8Array.from(bytes)], "reply.png", { type: "image/png" }))
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
    },
    [...png(4, 4, [220, 30, 30])],
  )
  // A pasted image waits in the box until the reader sends it.
  await field.press("Enter")
  const chat = writer.getByRole("log", { name: "Chat" })
  const image = chat.getByRole("img", { name: "reply.png" })
  await image.waitFor({ timeout: WAIT })
  await chat.getByRole("button", { name: "Edit your message" }).click({ timeout: WAIT })
  const patched = writer.waitForResponse(
    (response) => response.request().method() === "PATCH" && new URL(response.url()).pathname.includes("/decision/"),
  )
  await chat.getByRole("button", { name: "Delete message" }).click({ timeout: WAIT })
  check((await patched).ok(), "the viewer removes the saved message")
  await image.waitFor({ state: "detached", timeout: WAIT })
  await writer.reload()
  await waitForHydration(writer)
  await openChat(writer)
  await field.waitFor({ timeout: WAIT })
  check((await image.count()) === 0, "the image stays removed after reload")
})

await step("18. The Inbox and What’s new share the release’s read state", async (check) => {
  const { version } = await api(owner, "/api/health")
  const previous = { name: "drop-seen-version", value: "0.0.0", url: origin.href }
  const seen = async () => (await owner.cookies()).find((cookie) => cookie.name === previous.name)?.value
  await owner.addCookies([previous])
  const { reader, writer } = await openReaders(V1)
  const inbox = (page) => page.locator(BAR).getByRole("button", { name: /^Inbox/ })
  check(!(await inbox(reader).count()), "guests have no Inbox")
  if (!check(await until(() => inbox(writer).isVisible()), "the signed-in reader can open Inbox from the pill")) return
  const whatsNew = writer.getByRole("button", { name: /^What's new/ })
  await whatsNew.waitFor()
  await inbox(writer).press("Enter")
  const notice = writer.getByText(`Drop v${version} is out`, { exact: true })
  await notice.waitFor()
  check((await seen()) === previous.value, "opening Inbox leaves the notice unread")
  const documentUrl = writer.url()
  await mark(writer)
  await writer.getByRole("button", { name: `Drop v${version} is out` }).press("Enter")
  await writer.locator("article h2").first().waitFor()
  assert.equal(writer.url(), documentUrl)
  const modal = writer.getByRole("dialog", { name: "What's new" })
  await modal.getByText(`Drop v${version}`, { exact: true }).waitFor()
  check(await until(async () => (await seen()) === version), "opening the release marks it read")
  await writer.keyboard.press("Escape")
  await modal.waitFor({ state: "hidden" })
  check(
    await until(() => inbox(writer).evaluate((el) => el === document.activeElement)),
    "focus returns to the Inbox toggle",
  )
  checkKept(check, await kept(writer), "reading the release")

  await owner.addCookies([previous])
  await open(writer, new URL(documentUrl).pathname)
  await whatsNew.press("Enter")
  await modal.getByText(`Drop v${version}`, { exact: true }).waitFor()
  await writer.locator("aside").getByText("What's new", { exact: true }).waitFor({ state: "detached" })
  await modal.getByRole("button", { name: "Close" }).press("Enter")
  await modal.waitFor({ state: "hidden" })
  const account = writer.getByRole("button", { name: /Account menu$/ })
  check(
    await until(() => account.evaluate((el) => el === document.activeElement)),
    "focus returns to the sidebar account menu",
  )

  await owner.addCookies([previous])
  await open(writer, "/inbox", "#inbox-list")
  await notice.click()
  const notes = writer.locator("#inbox-detail article")
  await notes.getByText(`Drop v${version}`, { exact: true }).waitFor()
  assert.equal(new URL(writer.url()).pathname, "/inbox")
  await writer.locator('#inbox-list [aria-current="true"]').filter({ has: notice }).waitFor()
  check(await until(async () => (await seen()) === version), "reading the release in Inbox clears the notice")
  await writer.setViewportSize({ width: 390, height: 844 })
  await writer.getByRole("button", { name: "Back to Inbox" }).click()
  await writer.locator("#inbox-list").waitFor()
  check(!(await notice.count()), "leaving the release clears its row")
  await writer.setViewportSize({ width: 1400, height: 900 })

  const path = new URL(reader.url()).pathname
  await owner.addCookies([previous])
  await open(writer, path)
  await inbox(writer).click()
  await notice.hover()
  await writer.getByRole("button", { name: "Mark as read" }).click()
  check(await until(async () => (await seen()) === version), "Mark as read clears the notice")
  check(new URL(writer.url()).pathname === path, "marking read keeps the document open")
  await open(writer, path)
  check(!(await whatsNew.count()), "the sidebar notice stays gone after reload")
  await inbox(writer).click()
  const openInbox = writer.getByRole("link", { name: "Open Inbox" })
  await openInbox.waitFor()
  check(!(await notice.count()), "the read release stays out of Inbox")
  await inbox(writer).click()
  await openInbox.waitFor({ state: "hidden" })
  await inbox(writer).click()
  await openInbox.waitFor()
  await writer.frameLocator('iframe[title="Live plan"]:not([inert])').getByText(V1).click()
  await openInbox.waitFor({ state: "hidden" })

  const longDoc = await publish(owner, "Long touch plan", "A line to scroll past.\n\n".repeat(80))
  const mobile = await browser.newContext({
    storageState: await owner.storageState(),
    viewport: { width: 700, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const tablet = await mobile.newPage()
    await open(tablet, `/drops/${longDoc.id}`)
    const link = tablet.getByRole("link", { name: "Open Inbox" })
    await inbox(tablet).tap()
    await link.waitFor({ timeout: WAIT })
    await tablet.touchscreen.tap(4, 200)
    await link.waitFor({ state: "hidden", timeout: WAIT })

    await inbox(tablet).tap()
    await link.waitFor({ timeout: WAIT })
    const touch = await mobile.newCDPSession(tablet)
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 4, y: 380 }] })
    for (const y of [340, 300, 260, 220, 180]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 4, y }] })
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await link.waitFor({ state: "hidden", timeout: WAIT })

    await tablet.setViewportSize({ width: 390, height: 844 })
    await (await openPhoneActions(tablet)).getByRole("link", { name: "Inbox" }).tap()
    await tablet.locator("#inbox-list").waitFor({ timeout: WAIT })
  } finally {
    await mobile.close()
  }
})

await step("19. A shared folder delivers site comments only to followers who can still see it", async (check) => {
  const follower = await browser.newContext()
  await signUp(follower, "Follower", `follow-${crypto.randomUUID()}@example.test`)
  const folder = await api(owner, "/api/folders", { title: "Portals" })
  const share = (share) => api(owner, `/api/drops/${folder.id}`, { share }, "PATCH")
  await share("public_comment")
  const host = `preview-${crypto.randomUUID()}.example.test`
  const { id } = await api(owner, "/api/sites", { url: `https://*.${host}`, title: "Previews", folder: folder.id })
  const preview = async (subdomain) => {
    const url = `https://${subdomain}.${host}`
    const { sites } = await api(owner, "/api/review/sites", { origin: url })
    const { token } = await api(owner, "/api/review/token", { origin: url, choice: sites[0].choice })
    return {
      async comment(body, screenshot) {
        const data = {
          body,
          page: "/orders",
          selector: "main > button",
          ox: 100,
          oy: 200,
          ow: 300,
          oh: 150,
          viewport: { width: 1440, height: 900 },
          requestId: crypto.randomUUID(),
        }
        const form = new FormData()
        form.set("data", JSON.stringify(data))
        if (screenshot) form.set("screenshot", new Blob([screenshot], { type: "image/png" }), "page.png")
        const response = await fetch(new URL("/api/review/comments", origin).href, {
          method: "POST",
          headers: { origin: url, authorization: `Bearer ${token}` },
          body: form,
        })
        assert.ok(response.ok, await response.text())
      },
    }
  }
  const north = await preview("north")
  const south = await preview("south")
  const inbox = () => api(follower, "/api/inbox")
  const follow = (follow) => api(follower, "/api/inbox/follow", { folderId: folder.id, follow }, "PUT")
  await north.comment("Unwatched", png(800, 450, [30, 160, 60]))
  await follow(true)
  await north.comment("Check the delivery date")
  await south.comment("Add the tracking number")
  await north.comment("Make the label larger")
  assert.ok(await until(async () => (await inbox()).items.length === 3), "all three comments are delivered")
  const { items } = await inbox()
  const delivery = items.find((item) => item.body === "Add the tracking number")
  assert.ok(delivery)
  assert.equal(delivery.drop.label, `south.${host}/orders`)
  check(
    items.every((item) => item.drop.id === id && item.folder.id === folder.id && !item.read),
    "all three arrive unread on the same Drop in the same folder",
  )
  check(
    items.filter((item) => item !== delivery).every((item) => item.drop.label === `north.${host}/orders`),
    "north has its own preview label",
  )
  await owner.grantPermissions(["clipboard-read", "clipboard-write"], { origin: origin.origin })
  const review = await tab(owner)
  await open(review, `/drops/${id}`)
  // The page's own list: the side panel keeps a second comment list mounted while it is closed.
  const listed = review.locator("section[aria-labelledby='site-comments-heading']").getByRole("listitem")
  const withShot = listed.filter({ hasText: "Unwatched" })
  await withShot.locator("img[alt^='Screenshot']").waitFor({ state: "attached" })
  const copyImage = withShot.getByRole("button", { name: "Copy full screenshot for comment" })
  // A refresh can replace the row between waitFor and count. A strict click waits for one actionable button.
  await copyImage.click()
  await review.getByText("Image copied").waitFor()
  const imageTypes = await review.evaluate(async () => (await navigator.clipboard.read()).map((item) => item.types))
  assert.deepEqual(imageTypes, [["image/png"]])
  const row = listed.filter({ hasText: delivery.body })
  assert.equal(await row.getByRole("button", { name: "Copy full screenshot for comment" }).count(), 0)
  await row.getByRole("button", { name: "Copy link to comment" }).click()
  await review.getByText("Link to the comment copied").waitFor()
  const link = await review.evaluate(() => navigator.clipboard.readText())
  const copied = new URL(link)
  const inboxLink = new URL(delivery.drop.url, origin)
  assert.equal(copied.origin + copied.pathname, inboxLink.origin + inboxLink.pathname)
  assert.equal(copied.searchParams.get("comment"), inboxLink.searchParams.get("comment"))
  assert.equal(copied.searchParams.get("preview"), "south")
  assert.equal(copied.searchParams.get("path"), "/orders")
  const prompt = row.getByRole("button", { name: "Copy prompt for comment #3" })
  await prompt.click()
  await review.getByText("Prompt copied").waitFor()
  assert.equal(await review.evaluate(() => navigator.clipboard.readText()), `${link}`)
  check(!new URL(review.url()).searchParams.has("comment"), "copying leaves the thread closed")
  await review.close()

  const page = await follower.newPage()
  const seen = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/drops/${id}/seen` && response.request().method() === "PUT",
    { timeout: WAIT },
  )
  await Promise.all([open(page, link), seen])
  assert.ok((await seen).ok())
  await page.locator("[data-comment-editor]").getByText(delivery.body, { exact: true }).waitFor({ timeout: WAIT })
  await follower.grantPermissions(["clipboard-read", "clipboard-write"], { origin: origin.origin })
  await page.getByRole("button", { name: "More actions", exact: true }).click()
  await page.getByRole("menuitem", { name: "Copy prompt", exact: true }).click()
  await page.getByText("Prompt copied").waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${link}`)
  const readIds = async () => (await inbox()).items.filter((item) => item.read).map((item) => item.id)
  assert.deepEqual(await readIds(), [delivery.id])
  await page.close()

  await share("private")
  assert.deepEqual((await inbox()).items, [])
  await share("public_comment")
  assert.deepEqual(
    (await inbox()).items.map((item) => item.id),
    items.map((item) => item.id),
  )
  await follow(false)
  await south.comment("No longer following")
  check(!(await inbox()).items.some((item) => item.body === "No longer following"), "unfollowing stops delivery")
  await follower.close()
})

const layoutPoll = "\n\n::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::"
await step("20. Markdown: a phone answers a question in the chat its bottom edge opens", async (check) => {
  const doc = await publish(owner, "Phone question", V1 + layoutPoll)
  const page = await tab(owner)
  await page.setViewportSize({ width: 375, height: 667 })
  await open(page, `/drops/${doc.id}`)

  const lip = phoneLip(page)
  await lip.waitFor({ timeout: WAIT })
  check((await page.getByRole("textbox").count()) === 0, "no field shows until the chat is open")
  await page.setViewportSize({ width: 844, height: 390 })
  await lip.waitFor({ state: "hidden", timeout: WAIT })
  await page.setViewportSize({ width: 375, height: 667 })
  await lip.click({ timeout: WAIT })
  const chat = page.getByRole("log", { name: "Chat" })
  await chat.getByRole("radio", { name: /Tabs/ }).press("Escape", { timeout: WAIT })
  await chat.waitFor({ state: "hidden", timeout: WAIT })
  check(await until(() => lip.evaluate((element) => element === document.activeElement)), "focus returns to the edge")
  await page.close()
})

await step("21. Answered questions keep number shortcuts and show in a phone's chat in Inbox", async (check) => {
  const doc = await publish(owner, "Answered question", V1 + layoutPoll)
  await api(owner, `/api/drops/${doc.id}/decision`, { question: "layout", options: [1] }, "PUT")
  const page = await tab(owner)
  await open(page, `/drops/${doc.id}`)
  await openChat(page)
  const sidebar = page.getByRole("log", { name: "Chat" }).getByRole("radio", { name: /Sidebar/, checked: true })
  await sidebar.waitFor({ timeout: WAIT })
  await sidebar.press("1")
  const tabs = page.getByRole("radio", { name: /Tabs/, checked: true })
  check(await until(() => tabs.isVisible()), "1 selects the first option even when the question already has an answer")

  await page.setViewportSize({ width: 360, height: 780 })
  await open(page, `/inbox?drop=${doc.id}`)
  check(await page.locator(BAR).isHidden(), "the bottom edge takes the toolbar's place")
  const chat = page.getByRole("log", { name: "Chat" })
  await chat.getByRole("radio", { name: /Tabs/, checked: true }).press("Escape", { timeout: WAIT })
  await chat.waitFor({ state: "hidden", timeout: WAIT })
  await page.locator("[data-phone-lip]:focus").waitFor({ timeout: WAIT })
  await page.close()
})

await step("22. Open one Inbox thread without reading its neighbour, then switch in the same viewer", async (check) => {
  const member = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  const { user } = await signUp(member, "Alex", `alex-${crypto.randomUUID()}@example.test`)
  const doc = await publish(member, "Weekend in Ordesa", "Bus tickets.\n\nBook a table.")
  const comment = (context, drop, quote, body, mentions = []) =>
    api(context, `/api/drops/${drop.id}/comments`, {
      kind: "text",
      selector: "p",
      ox: 0,
      oy: 0,
      quote,
      body,
      mentions,
      requestId: crypto.randomUUID(),
    })
  const first = await comment(member, doc, "Bus tickets.", "Have you bought the tickets?")
  await api(owner, `/api/comments/${first.id}/replies`, {
    body: "I have both tickets.",
    requestId: crypto.randomUUID(),
  })
  await comment(owner, doc, "Book a table.", "@Alex Table for two?", [user.id])
  const page = await tab(member)
  const button = (name) => page.getByRole("button", { name })
  const bar = page.locator(BAR)
  const inbox = async () => (await api(member, "/api/inbox")).items.map((item) => item.read)
  await open(page, `/drops/${doc.id}`)
  await bar.getByRole("button", { name: /^Inbox/ }).click()
  await button(/Table for two/).click()
  const thread = page.locator("[data-comment-editor]")
  await thread.filter({ hasText: "Table for two?" }).waitFor()
  check(await until(async () => (await inbox())[0]), "opening the mention reads it")
  assert.deepEqual(await inbox(), [true, false])

  await mark(page)
  await page.keyboard.press("j")
  await page.locator('button[aria-current="true"]').filter({ hasText: "both tickets" }).waitFor()
  const ticketsThread = thread.filter({ hasText: "Have you bought the tickets?" })
  await ticketsThread.waitFor()
  checkKept(check, await kept(page), "switching threads")
  check(await until(async () => (await inbox()).every(Boolean)), "both are now read")
  await ticketsThread
    .locator('[data-slot="comment-thread-header"]')
    .getByRole("button", { name: /^(Back to comments|Close)$/ })
    .click()
  await ticketsThread.waitFor({ state: "hidden" })
  await page.locator(`[data-slot="comment-panel-item"][data-thread-id="${first.id}"]`).click()
  await ticketsThread.locator("textarea:focus").waitFor()
  await page.waitForURL((url) => url.searchParams.has("comment"))
  const inboxSelection = page.url()
  const selectedComment = new URL(inboxSelection).searchParams.get("comment")
  assert.ok(selectedComment)
  assert.equal(await bar.getByLabel("Open drop").count(), 0)
  await bar.getByRole("button", { name: "More", exact: true }).click()
  await page.getByRole("menuitem", { name: "Open drop" }).click()
  await page.waitForURL((url) => url.pathname.startsWith("/d/"))
  assert.equal(new URL(page.url()).searchParams.get("comment"), selectedComment)
  await thread.filter({ hasText: "Have you bought the tickets?" }).waitFor()
  await bar.getByRole("button", { name: "Back to Inbox" }).click()
  await page.waitForURL(inboxSelection)
  await ticketsThread.waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  const dots = page.locator("[data-top-nav] .folder-dot")
  await dots.first().waitFor()
  assert.equal(await dots.count(), 2, "each thread is an item to move to")
  await page.locator("[data-top-nav]").getByRole("button", { name: "Back to Inbox" }).click()
  await button(/both tickets/).click()
  await (await openPhoneActions(page)).getByRole("button", { name: "Done", exact: true }).click()
  await button("Undo").waitFor()
  await thread.filter({ hasText: "Table for two?" }).waitFor()
  assert.equal(await dots.count(), 0, "the finished thread took its dot")
  await page.locator("[data-top-nav]").getByRole("button", { name: "Back to Inbox" }).click()
  await button(/Table for two/).waitFor()
  check(!(await button(/both tickets/).count()), "Done only removes the selected thread")
  await openDone(page)
  await button(/both tickets/).waitFor()
  assert.ok(!(await visibleAction(button("Restore"))))
  await button(/both tickets/).hover()
  await button("Restore").click()
  await page.getByText("Nothing done yet.").waitFor()
  await page.locator("#inbox-list").getByRole("button", { name: "Back to Inbox" }).click()
  await button(/both tickets/).waitFor()
  await button(/Table for two/).waitFor()
  await page.close()

  const hotel = await publish(member, "Accommodation", "Book a room.")
  await comment(owner, hotel, "Book a room.", "@Alex Which hotel?", [user.id])
  const preview = await tab(member)
  await open(preview, `/drops/${doc.id}`)
  await preview
    .locator(BAR)
    .getByRole("button", { name: /^Inbox/ })
    .click()
  const bodyStyle = async (name, body) => {
    const text = preview.getByRole("button", { name }).getByText(body)
    await text.waitFor({ timeout: WAIT })
    return text.evaluate((element) => {
      const { color, fontWeight } = getComputedStyle(element)
      return { color, weight: Number(fontWeight) }
    })
  }
  const readStyle = await bodyStyle(/^(?!Unread,).*Table for two/, /Table for two/)
  const unreadStyle = await bodyStyle(/^Unread,.*Which hotel/, /Which hotel/)
  check(unreadStyle.color !== readStyle.color && unreadStyle.weight > readStyle.weight, "unread previews stand out")
  await member.close()
})

await step("23. Read, finish and restore private cards in the Inbox", async (check) => {
  await owner.grantPermissions(["clipboard-read", "clipboard-write"], { origin: origin.origin })
  const folder = await api(owner, "/api/folders", { title: "Decisions" })
  await api(owner, `/api/drops/${folder.id}`, { share: "private" }, "PATCH")
  const cards = new Map()
  for (const title of ["Book tickets", "Pick a hotel"]) {
    const card = await api(owner, "/api/drops", {
      filename: "plan.md",
      title,
      content: "# " + title,
      folder: folder.id,
    })
    cards.set(title, card.id)
  }
  await api(owner, "/api/inbox/follow", { folderId: folder.id, follow: true, queue: true }, "PUT")
  const page = await tab(owner)
  const selected = async (title) => {
    const current = page.locator('#inbox-list button[aria-current="true"]')
    try {
      await current.filter({ hasText: title }).waitFor()
    } catch {
      const rows = await page.locator("#inbox-list li").allInnerTexts()
      throw new Error(
        `"${title}" was never the selected card. Selected: ${JSON.stringify(await current.allInnerTexts())}, listed: ${JSON.stringify(rows)}`,
      )
    }
  }
  const navigate = async (key) => {
    await page.locator('[aria-modal="true"], :modal, [data-pill-customize]').first().waitFor({ state: "detached" })
    await page.keyboard.press(key)
  }
  const preview = (title) =>
    page.frameLocator(`iframe[title="${title}"]:not([inert])`).getByRole("heading", { name: title })
  const bar = page.locator(BAR)
  const tickets = (url) => url.pathname === `/api/drops/${cards.get("Book tickets")}`
  let loadingTickets = false
  const releaseTickets = Promise.withResolvers()
  await page.route(tickets, async (route) => {
    loadingTickets = true
    await releaseTickets.promise
    await route.continue()
  })
  await page.goto(new URL("/inbox", origin).href)
  const hotel = page.getByRole("button", { name: /Pick a hotel/ })
  await hotel.waitFor()
  const queue = async () => (await api(owner, "/api/inbox?view=queue")).items
  const card = (await queue()).find((item) => item.drop.id === cards.get("Pick a hotel"))
  const snooze = (snoozeUntil) => api(owner, "/api/inbox/read", { ids: [card.id], snoozeUntil }, "PUT")
  await snooze(Date.now() + 60_000)
  await hotel.waitFor({ state: "hidden", timeout: 10_000 })
  await snooze(null)
  await hotel.waitFor({ timeout: 10_000 })
  const wakeAt = Date.now() + 4_000
  await snooze(wakeAt)
  await hotel.waitFor({ state: "hidden", timeout: 10_000 })
  await hotel.waitFor({ timeout: 10_000 })
  check(Date.now() >= wakeAt, "The scheduled notice brings the card back at its wake time")
  const row = page.locator("#inbox-list li").filter({ has: hotel })
  const clock = row.getByRole("button", { name: "Snooze" })
  const done = row.getByRole("button", { name: "Done", exact: true })
  assert.ok(await until(async () => !(await visibleAction(clock))))
  assert.ok(!(await visibleAction(done)))
  const before = await hotel.boundingBox()
  await hotel.hover()
  assert.ok(await until(() => visibleAction(clock)))
  assert.ok(await visibleAction(done))
  assert.deepEqual(await hotel.boundingBox(), before)
  await page.mouse.move(0, 0)
  // Check tab order before Snooze and Done remove the row and Undo recreates it.
  await hotel.press("Tab")
  check(await clock.evaluate((button) => button === document.activeElement), "Tab reaches Snooze from the row")
  await page.keyboard.press("Tab")
  check(await done.evaluate((button) => button === document.activeElement), "Tab reaches Done from Snooze")
  await hotel.hover()
  await clock.click()
  const tomorrow = page.getByRole("menuitem", { name: /Tomorrow/ })
  await tomorrow.hover()
  const trigger = page.locator('#inbox-list [aria-label="Snooze"][aria-expanded="true"]')
  check(await visibleAction(trigger), "the clock stays visible while picking a time")
  const menu = await page.getByRole("menu").boundingBox()
  const anchor = await trigger.boundingBox()
  assert.ok(menu.x <= anchor.x && menu.x + menu.width >= anchor.x, "the menu opens at the clock")
  // Optimistic rows can reappear briefly before the previous write's refresh removes them.
  // Wait for the filtered list to confirm each change before acting on the row again.
  const changeHotel = async (action, present) => {
    await Promise.all([
      page.waitForResponse(async (response) => {
        const { pathname, searchParams } = new URL(response.url())
        if (pathname !== "/api/inbox" || !response.ok()) return false
        if (searchParams.get("view") !== "pending") return false
        const { items } = await response.json()
        return items.some((item) => item.id === card.id) === present
      }),
      action(),
    ])
    await hotel.waitFor({ state: present ? "visible" : "hidden" })
  }
  const undo = page.getByRole("button", { name: "Undo" })
  await changeHotel(() => tomorrow.click(), false)
  await changeHotel(() => undo.click(), true)
  await undo.waitFor({ state: "hidden" })
  await changeHotel(() => done.press("Enter"), false)
  await changeHotel(() => undo.click(), true)
  await undo.waitFor({ state: "hidden" })
  await page.mouse.move(0, 0)
  assert.ok(await until(async () => !(await visibleAction(clock))))
  await navigate("j")
  await selected("Pick a hotel")
  await page.locator(BAR).waitFor()
  check(!(await bar.getByRole("button", { name: "More", exact: true }).count()), "the Inbox has no More menu")
  await preview("Pick a hotel").click({ button: "right" })
  const docMenu = page.getByRole("menu", { name: "Document" })
  await docMenu.getByRole("menuitem", { name: "Open Details" }).click()
  const panel = page.locator("[data-drop-details]")
  const copy = panel.getByRole("button", { name: "Copy link", exact: true })
  const access = panel.getByRole("radiogroup", { name: "Who can open it" })
  const option = (name) => access.getByRole("radio", { name, exact: true })
  await panel.getByText(/public to anyone with the link/).waitFor()
  assert.ok(await option("Restricted").isChecked())
  assert.ok(await copy.isEnabled())
  for (const [label, hint] of [
    ["View", "Sign in to comment"],
    ["Comment", "without signing in"],
    ["Edit", "Signed-in users and their agents"],
    ["Restricted", "Copying the link"],
  ]) {
    await option(label).click()
    await panel.getByRole("status").filter({ hasText: hint }).first().waitFor()
    await panel.locator('[aria-busy="true"]').waitFor({ state: "hidden" })
    assert.ok(await option(label).isChecked())
    assert.equal(await copy.count(), 1)
    assert.ok(await copy.isEnabled())
  }
  await panel.getByRole("radiogroup", { name: "Width" }).getByRole("radio", { name: "Wide", exact: true }).click()
  await panel.getByRole("radiogroup", { name: "Width" }).getByRole("radio", { name: "Readable" }).click()
  await panel.getByRole("radiogroup", { name: "Lifetime" }).getByRole("radio", { name: "Forever" }).waitFor()
  check(!(await panel.getByRole("button", { name: /Marker|Rulers|Zen/ }).count()), "page tools stay in the menu")
  const pageTools = panel.getByText("Page tools", { exact: true })
  await pageTools.click()
  for (const name of ["Marker", "Rulers and guides", "Zen mode"]) {
    await panel.getByRole("button", { name, exact: true }).waitFor()
  }
  await pageTools.click()
  await preview("Pick a hotel").click({ button: "right" })
  check(!(await docMenu.getByRole("menuitem", { name: "Open Details" }).count()), "the menu skips the tab that is open")
  await docMenu.getByRole("menuitemradio", { name: "View" }).click()
  await docMenu.getByRole("status").filter({ hasText: "Sign in to comment" }).waitFor()
  await docMenu.locator('[aria-busy="true"]').waitFor({ state: "hidden" })
  check(await docMenu.isVisible(), "choosing access keeps the menu open")
  await docMenu.getByRole("menuitemradio", { name: "Restricted" }).click()
  await docMenu.getByRole("status").filter({ hasText: "Copying the link" }).waitFor()
  await docMenu.locator('[aria-busy="true"]').waitFor({ state: "hidden" })
  await docMenu.getByRole("menuitem", { name: "Rulers and guides" }).waitFor()
  await docMenu.getByRole("menuitem", { name: "Zen mode" }).waitFor()
  await docMenu.getByRole("menuitem", { name: "Marker" }).waitFor()
  await page.keyboard.press("Escape")
  await docMenu.waitFor({ state: "hidden" })
  try {
    await navigate("j")
    await selected("Book tickets")
    assert.ok(await until(() => loadingTickets), "the incoming card is still loading")
    await preview("Pick a hotel").waitFor()
    await page.locator(".loading-drop").waitFor()
    assert.equal(await bar.getByRole("button", { name: "Done", exact: true }).count(), 0)
  } finally {
    releaseTickets.resolve()
    await page.unrouteAll({ behavior: "wait" })
  }
  await preview("Book tickets").waitFor()
  await page.locator(".loading-drop").waitFor({ state: "hidden" })
  await bar.getByRole("button", { name: "Done", exact: true }).waitFor()
  await navigate("k")
  await selected("Pick a hotel")
  await preview("Pick a hotel").waitFor()
  await (await openInboxDetails(page)).getByRole("button", { name: /Customize pill/ }).click()
  const shortcut = page.getByLabel("Shortcut for Done")
  assert.equal(await shortcut.inputValue(), "")
  await shortcut.press("j")
  await page.getByText(/J is taken/).waitFor()
  await shortcut.press("f")
  await page.locator("[data-pill-customize]").getByRole("button", { name: "Close" }).click()
  await shortcut.waitFor({ state: "hidden" })
  await preview("Pick a hotel").click()
  await page.keyboard.press("f")
  await selected("Book tickets")
  await preview("Book tickets").click()
  await page.keyboard.press("ControlOrMeta+z")
  await selected("Pick a hotel")
  await bar.getByRole("button", { name: "Done", exact: true }).click()
  await selected("Book tickets")
  check(await until(async () => (await queue()).length === 1), "reading the next card keeps it pending")
  await openDone(page)
  await page.getByRole("button", { name: /Pick a hotel/ }).click()
  await bar.getByRole("button", { name: "Restore", exact: true }).click()
  check(await until(async () => (await queue()).length === 2), "Restore returns the card to the queue")
  await page.getByRole("button", { name: "Show sidebar" }).click()
  await page.getByRole("button", { name: "New drop" }).click()
  await page.getByRole("menuitem", { name: "New message" }).click()
  const subject = page.getByPlaceholder("What it's about")
  await subject.pressSequentially("jk")
  assert.equal(await subject.inputValue(), "jk")
  await page.close()
})

await step("24. Docs stays expanded without changing the saved sidebar preference", async (check) => {
  const page = await tab(owner)
  await owner.clearCookies({ name: "drop-inbox-sidebar-open" })
  await owner.addCookies([
    { name: "drop-sidebar-nav", value: encodeURIComponent(JSON.stringify({ collapsed: true })), url: origin.href },
  ])
  await open(page, "/docs/changelog", "article")
  const docs = page.getByRole("navigation", { name: "Docs" })
  if (!check(await docs.isVisible(), "Docs stays visible when the dashboard was collapsed")) return
  await docs.getByRole("link", { name: "Overview" }).click()
  await page.waitForURL(new URL("/docs/self-host", origin).href)
  await page.keyboard.press("ControlOrMeta+b")
  check(await docs.getByRole("link", { name: "What's new" }).isVisible(), "other sections stay open")
  check(!(await page.getByRole("button", { name: "Collapse sidebar" }).count()), "Docs has no collapse button")
  await open(page, "/drops", '[role="radiogroup"]')
  await page.getByRole("button", { name: "Show sidebar" }).waitFor()
  await page.keyboard.press("ControlOrMeta+b")
  const main = page.getByRole("navigation", { name: "Main" })
  await main.waitFor()
  await open(page, "/inbox", "#inbox-list")
  check(!(await main.isVisible()), "the Inbox starts with the sidebar folded")
  await page.getByRole("button", { name: "Show sidebar" }).click()
  await main.waitFor()
  await page.reload()
  await waitForHydration(page, "#inbox-list")
  await main.waitFor()
  await page.keyboard.press("ControlOrMeta+b")
  await main.waitFor({ state: "hidden" })
  await open(page, "/drops", '[role="radiogroup"]')
  check(await main.isVisible(), "folding it in the Inbox leaves the other pages alone")
  await page.close()
})

await step(
  "25. Markdown: Human only writes in the editor under a paragraph and saves each text as a version",
  async (check) => {
    const doc = await publish(
      owner,
      "Weekend trip",
      'We leave Friday after work.\n\n::draft{#d1 author="Owner"}\nSomewhere __quiet__ near the beach.\n::\n\nPacking list comes later.',
    )
    const version = async () => (await api(owner, `/api/drops/${doc.id}`)).version
    const page = await tab(owner)
    await open(page, `/drops/${doc.id}`)
    const editor = page.locator("[data-draft-notes-editor] .ProseMirror")
    const closed = () => until(async () => !(await editor.count()))
    // The editor draws before it takes focus, and keys typed in between reach the doc, whose shortcuts open Drop's tools.
    const ready = () =>
      until(
        async () =>
          (await editor.isVisible()) && (await page.evaluate(() => document.activeElement?.matches(".ProseMirror"))),
      )
    // A new version can swap in a new frame, so each check looks the doc's frame up again.
    const live = (test) =>
      until(async () => {
        const found = await docFrame(page)
        return found && (await test(found)) ? found : null
      })
    let frame = await until(() => docFrame(page))
    if (!check(frame, "the doc renders")) return
    await frame.evaluate(() => window.focus())
    await page.keyboard.press("d")
    const drafting = () =>
      docFrame(page).then((found) => found?.evaluate(() => "dropDraftMode" in document.documentElement.dataset))
    if (!check(await until(drafting), "D turns Draft on")) return

    // Opening notes and leaving them untouched publishes nothing, though the editor writes __quiet__ as **quiet**.
    await frame.locator("section.drop-draft[data-draft='d1'] .drop-draft-notes").click()
    if (!check(await until(() => editor.isVisible()), "a click on the notes opens them")) return
    await frame.locator("h1").click()
    check(await closed(), "a click away closes the untouched notes")
    await page.waitForTimeout(1000)
    check((await version()) === 1, "untouched notes publish no version")

    await frame.locator("p", { hasText: "We leave Friday" }).click({ position: { x: 30, y: 6 } })
    if (!check(await ready(), "a click opens the editor under the paragraph")) return
    await page.keyboard.type("Where do we park?")
    await page.keyboard.press("Control+Enter")
    await page.keyboard.type("Ask the host about the second car.")
    check((await editor.locator("p").count()) === 2, "Ctrl+Enter starts a new paragraph")
    // The resize observer sends the new editor height to the document frame asynchronously.
    let held, drawn
    const aligned = await until(async () => {
      ;[held, drawn] = await Promise.all([
        frame.locator("[data-draft-composer] .drop-draft-notes").boundingBox(),
        page.locator("[data-draft-notes-editor]").boundingBox(),
      ])
      return (
        held &&
        drawn &&
        Math.abs(held.x - drawn.x) < 2 &&
        Math.abs(held.y - drawn.y) < 2 &&
        Math.abs(held.height - drawn.height) < 2
      )
    })
    check(aligned, `the editor covers the box the doc holds for it: ${JSON.stringify({ held, drawn })}`)
    await shot(page, "25-draft-writing")
    await page.keyboard.press("Enter")
    check(await closed(), "Enter saves and closes the editor")
    check(await until(async () => (await version()) === 2), "the draft is published as v2")
    frame = await live(async (found) =>
      /Where do we park\?\s+Ask the host about the second car\./.test(
        await found.locator("section.drop-draft[data-draft='d2'] .drop-draft-notes").innerText(),
      ),
    )
    if (!check(frame, "v2 shows the new draft with both paragraphs")) return

    check(await until(drafting), "Draft stays on after the save")
    frame = await until(() => docFrame(page))
    await frame.locator("section.drop-draft[data-draft='d1'] .drop-draft-notes").click()
    if (!check(await ready(), "a click on a draft's notes edits them")) return
    check((await editor.locator("strong").innerText()) === "quiet", "the notes open with their formatting")
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type(" With parking.")
    await frame.locator("h1").click()
    check(await closed(), "a click in the doc saves the notes")
    check(await until(async () => (await version()) === 3), "the edit is published as v3")
    frame = await live(async (found) =>
      (await found.locator("section.drop-draft[data-draft='d1']").innerText()).includes("With parking."),
    )
    if (!check(frame, "v3 shows the edited notes")) return
    check(await until(drafting), "Draft stays on after the edit")
    frame = await until(() => docFrame(page))

    await frame.locator("p", { hasText: "Packing list" }).click()
    if (!check(await ready(), "a click opens another draft")) return
    await page.keyboard.type("Never mind")
    await page.keyboard.press("Escape")
    check(await closed(), "Esc discards the draft")
    check(
      await until(async () => (await frame.locator("[data-draft-composer]").count()) === 0),
      "the doc drops the box Esc discarded",
    )

    await frame.locator("p", { hasText: "Packing list" }).click()
    if (!check(await ready(), "the editor opens again")) return
    await page.keyboard.type("Bring towels.")
    await page.waitForFunction(
      (prefix) =>
        Object.keys(localStorage).some(
          (key) => key.startsWith(prefix) && localStorage.getItem(key) === "Bring towels.",
        ),
      `drop-draft-notes:${doc.id}:`,
    )
    // Leaving the page saves the open notes; here that save fails, as when the tab closes or the network drops.
    const drafts = "**/api/drops/*/drafts"
    await page.route(drafts, (route) => route.abort())
    await open(page, `/drops/${doc.id}`)
    await page.unroute(drafts)
    check((await version()) === 3, "the failed save published nothing")
    const bar = page.locator(BAR)
    await bar.getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitemcheckbox", { name: /^Human only/ }).click()
    if (!check(await until(drafting), "Draft turns on after reload")) return
    frame = await until(() => docFrame(page))
    await frame.locator("p", { hasText: "Packing list" }).click()
    check(
      await until(async () => (await editor.innerText().catch(() => "")) === "Bring towels."),
      "notes not yet saved come back after a reload",
    )
    assert.equal(await bar.getByRole("button", { name: /^Human only/ }).count(), 0)
    await bar.getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitemcheckbox", { name: /^Human only/ }).click()
    check(await closed(), "turning Draft off in the menu closes the editor")
    check(
      await until(async () => (await version()) === 4),
      "turning Draft off saves the open notes as v4, and Esc published nothing",
    )
    await page.close()
  },
)

await step("26. Markdown: a person edits, discards and promotes in a Human only block", async (check) => {
  const doc = await publish(
    owner,
    "Saturday",
    'We arrive at noon.\n\n::draft{#d1 author="Owner" agent="Claude"}\nWhere do we park?\n\n#reply\nAsk the host about the second car.\n::\n\nDinner at eight.',
  )
  const version = async () => (await api(owner, `/api/drops/${doc.id}`)).version
  const page = await tab(owner)
  await open(page, `/drops/${doc.id}`)
  const editor = page.locator("[data-draft-notes-editor] .ProseMirror")
  const live = (test) =>
    until(async () => {
      const found = await docFrame(page)
      return found && (await test(found)) ? found : null
    })
  const block = (found) => found.locator("section[data-draft='d1']")
  let frame = await live((found) => block(found).getByRole("button", { name: "Promote" }).isVisible())
  if (!check(frame, "the owner has Promote on the block")) return
  await shot(page, "26-human-only")

  await block(frame).hover()
  await block(frame).getByRole("button", { name: "Discard Claude’s text" }).click()
  check(await until(async () => (await version()) === 2), "Discard publishes v2")
  frame = await live(
    async (found) => (await block(found).count()) && !(await found.locator(".drop-draft-reply").count()),
  )
  if (!check(frame, "v2 has no suggestion")) return

  const edit = async () => {
    await block(frame).locator(".drop-draft-notes").click()
    return until(
      async () =>
        (await editor.isVisible()) && (await page.evaluate(() => document.activeElement?.matches(".ProseMirror"))),
    )
  }
  const before = await block(frame).locator(".drop-draft-notes").boundingBox()
  if (!check(await edit(), "a click on the text edits it without the Human only mode")) return
  const moved = async () => Math.abs((await editor.locator("p").boundingBox()).y - before.y)
  check(await until(async () => (await moved()) < 2), "the text stays where it was")
  await shot(page, "26-human-only-editing")
  await page.keyboard.press("ControlOrMeta+a")
  await page.getByRole("button", { name: "Link", exact: true }).click()
  const linkDialog = page.getByRole("dialog", { name: "Insert link" })
  const href = "https://example.com/parking"
  await linkDialog.getByRole("textbox", { name: "URL" }).fill(href)
  await linkDialog.getByRole("button", { name: "Insert", exact: true }).click()
  await editor.locator(`a[href="${href}"]`).waitFor()
  check((await version()) === 2, "editing a link does not save the text on blur")
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" Or park by the church.")
  await block(frame).getByRole("button", { name: "Promote" }).click()
  check(await until(async () => (await version()) === 4), "Promote saves the open text as v3 and publishes v4")
  frame = await live(async (found) => !(await found.locator("section.drop-draft").count()))
  if (!check(frame, "v4 has no block left")) return
  check(
    (await frame.locator("article p", { hasText: "Or park by the church." }).count()) === 1,
    "the text just written is a normal paragraph in its place",
  )
  await page.close()
})

await step(
  "27. A restricted drop stays closed to other accounts and keeps its link setting in reach",
  async (check) => {
    const member = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await signUp(member, "Alex Reader", `reader-${crypto.randomUUID()}@example.test`)
    const doc = await api(owner, "/api/drops", {
      filename: "brief.md",
      title: "Private brief",
      content: "# Private brief\n\nFor review.",
    })
    await api(owner, `/api/drops/${doc.id}`, { share: "private" }, "PATCH")
    const path = `/drops/${doc.id}`
    const closed = await member.request.get(new URL(`/api${path}`, origin).href)
    check(!closed.ok(), "another account cannot open the restricted drop")
    const writer = await tab(owner)
    await open(writer, path)
    await writer.locator(BAR).getByRole("button", { name: "Share drop" }).click()
    const panel = writer.getByRole("dialog", { name: "Share drop" })
    const access = panel.getByRole("radiogroup", { name: "Who can open it" })
    check(await access.getByRole("radio", { name: "Restricted" }).isChecked(), "the owner sees the current setting")
    check((await access.getByRole("radio").count()) === 4, "every setting shows at once")
    check(await panel.getByRole("button", { name: "Copy link" }).isEnabled(), "the owner can copy the restricted link")
    await writer.keyboard.press("Escape")
    await panel.waitFor({ state: "hidden" })
    await writer.close()
    await member.close()
  },
)

await step("28. Open the account and creation menus and validate a folder name", async (check) => {
  const page = await tab(owner)
  await page.goto(new URL("/drops", origin).href)
  await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
  await page.getByRole("button", { name: "Account menu" }).click()
  await page.getByRole("menu").getByRole("switch").waitFor()
  await page.keyboard.press("Escape")
  const create = page.getByRole("button", { name: "New drop", exact: true }).first()
  await create.click()
  await page.getByRole("menuitem", { name: "Folder", exact: true }).click()
  const folder = page.getByRole("dialog", { name: "New folder" })
  const title = folder.getByRole("textbox", { name: "Name" })
  const focused = () => title.evaluate((input) => input === document.activeElement)
  check(await until(focused), "the name takes focus when the menu hands off to the dialog")
  await folder.getByRole("button", { name: "Create" }).click()
  await folder.getByRole("alert").waitFor()
  check(await focused(), "a missing name returns focus to the invalid field")
  await page.keyboard.press("Escape")
  await folder.waitFor({ state: "hidden" })
  await create.click()
  await page.getByRole("menuitem", { name: "Folder", exact: true }).click()
  await folder.waitFor()
  await page.keyboard.press("Escape")
  await folder.waitFor({ state: "hidden" })
  const returned = () => create.evaluate((button) => button === document.activeElement)
  check(await until(returned), "cancelling the reopened folder dialog returns focus to New drop")
  await page.keyboard.press("Control+k")
  await page.getByPlaceholder(/Search drops/).waitFor()
  await page.close()
})

await step("29. A page prefix in the search palette opens that page on Enter", async (check) => {
  const page = await tab(owner)
  await open(page, "/drops", "#drops")
  await page.keyboard.press("Control+k")
  const input = page.getByPlaceholder(/Search drops/)
  const options = page.getByRole("dialog", { name: "Search" }).getByRole("option")
  for (const term of ["in", "box", "inb kind:doc"]) {
    await input.fill(term)
    check((await options.first().innerText()).startsWith("Show all drops"), `${term} keeps search first`)
  }
  await input.fill("Inbox")
  check((await options.first().innerText()) === "Inbox", "the exact page name comes first")
  await input.clear()
  await input.pressSequentially("inb")
  assert.equal(await options.first().innerText(), "Inbox")
  check((await options.nth(1).innerText()).includes("Show all drops matching “inb”"), "full search is one arrow away")
  await input.press("Enter")
  await page.waitForURL((url) => url.pathname === "/inbox")
  await page.close()
})

await step("30. Dropping a file starts an upload only in your own Drops", async (check) => {
  const page = await tab(owner)
  const uploads = []
  await page.route("**/api/files", (route) => {
    if (route.request().method() === "POST") uploads.push(page.url())
    return route.abort()
  })
  for (const path of ["/drops?tab=trash", "/drops?tab=with-me", "/drops"]) {
    await open(page, path, "#drops")
    await page
      .locator('#drops [role="radiogroup"], #drops h1')
      .first()
      .evaluate((target) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File(["hello"], "note.txt", { type: "text/plain" }))
        target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }))
      })
  }
  check(await until(() => uploads.includes(page.url())), "your own Drops starts the upload")
  check(uploads.length === 1, "Trash and Shared with me ignore the file")
  await page.close()
})

await browser.close()
const failed = results.filter((result) => result.failures.length)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in ${shots}`)
process.exit(failed.length ? 1 : 0)
