import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/live-versions.mjs checks that an open viewer takes a newly published
// version in place. Run it against a local Drop built for VPS (`DROP_HOST=vps nuxt build`, then
// `DROP_TEST_SIGNIN=true node .output/server/index.mjs`): `nuxt dev` serves no Realtime sockets, and the viewer hears of
// a new version through the memory driver's "latest" room.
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
    failures.push(`threw: ${error instanceof Error ? error.message.split("\n")[0] : error}`)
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
  if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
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

async function open(page, path) {
  await page.goto(new URL(path, origin).href)
  await page.locator(BAR).first().waitFor({ timeout: WAIT })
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

const shot = (page, name) => page.screenshot({ path: `${shots}${name}.png` })
const commentMode = (page) => page.getByRole("button", { name: /^Comments/ }).first()
const newComment = (page) => page.getByRole("region", { name: "New comment" }).getByRole("textbox", { name: "Comment" })

// The owner publishes; a guest, in a context of their own, reads the public link.
const owner = await browser.newContext({ viewport: { width: 1400, height: 900 } })
await api(owner, "/api/auth/sign-up/email", {
  name: "Owner",
  email: `live-${crypto.randomUUID()}@example.test`,
  password: "live-versions-password",
})
const guest = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const errors = []
const tab = async (context) => {
  const page = await context.newPage()
  page.on("pageerror", (error) => errors.push(error.message))
  return page
}

const V1 = "The first version's only paragraph."
const V2 = "The second version replaced it."
const V3 = "The third version, held while a comment is written."
const doc = await publish(owner, "Live plan", V1)
const reader = await tab(guest)
const writer = await tab(owner)
const viewers = [
  { page: reader, who: "public link", path: `/d/${doc.id}` },
  { page: writer, who: "/drops", path: `/drops/${doc.id}` },
]

await step("1. Markdown: both viewers show v2 in place", async (check) => {
  for (const { page, path, who } of viewers) {
    await open(page, path)
    check(await shows(page, V1), `${who}: v1 shows`)
    await mark(page)
  }
  await publish(owner, "Live plan", V2, doc.id)
  for (const { page, who } of viewers) {
    check(await shows(page, V2), `${who}: v2 shows without a reload`)
    checkKept(check, await kept(page), who)
    await shot(page, `1-${who.replace(/\W+/g, "-")}`)
  }
})

await step("2. Markdown: an open comment composer holds v3 until it closes", async (check) => {
  const page = writer
  await mark(page)
  if ((await commentMode(page).getAttribute("aria-pressed")) !== "true") await commentMode(page).click()
  const box = await page.locator("iframe").first().boundingBox()
  assert.ok(box, "the doc's frame is on the page")
  await page.mouse.click(box.x + box.width / 2, box.y + 120)
  await newComment(page).waitFor({ timeout: WAIT })
  const draft = "Half a thought about the second version"
  await newComment(page).fill(draft)

  await publish(owner, "Live plan", V3, doc.id)
  check(await shows(reader, V3), "the idle public reader shows v3")
  await page.waitForTimeout(HOLD_MS)
  const text = await frameText(page)
  check(text.includes(V2) && !text.includes(V3), "the writer still reads v2 while the composer is open")
  check(
    (await newComment(page)
      .inputValue()
      .catch(() => "")) === draft,
    "the draft is untouched",
  )
  await shot(page, "2-held")

  await page.keyboard.press("Escape")
  if ((await commentMode(page).getAttribute("aria-pressed")) === "true") await commentMode(page).click()
  check(await shows(page, V3), "v3 shows once the composer and comments close")
  checkKept(check, await kept(page), "/drops")
  await shot(page, "2-applied")
})

/** The frame the doc renders in, or null. */
async function docFrame(page) {
  for (const frame of page.frames().slice(1))
    if (await frame.evaluate(() => Boolean(document.querySelector("main > article.typeset"))).catch(() => false))
      return frame
  return null
}

await step("3. Markdown: the doc's frame takes v4 in place and marks what changed", async (check) => {
  const V4 = "The fourth version, patched into the open doc."
  for (const { page } of viewers) {
    await mark(page)
    await (await docFrame(page))?.evaluate(() => (window.__mark = 1))
  }
  await publish(owner, "Live plan", V4, doc.id)
  for (const { page, who } of viewers) {
    check(await shows(page, V4), `${who}: v4 shows`)
    checkKept(check, await kept(page), who)
    const frame = await docFrame(page)
    check((await frame?.evaluate(() => window.__mark)) === 1, `${who}: the doc's frame kept its document`)
    check(
      (await frame?.evaluate(() => document.querySelectorAll(".drop-changed").length)) >= 1,
      `${who}: the changed paragraph is marked`,
    )
    await shot(page, `3-${who.replace(/\W+/g, "-")}`)
  }
})

if (errors.length) console.log(`Page errors:\n${[...new Set(errors)].map((line) => `  ${line}`).join("\n")}`)
await browser.close()
const failed = results.filter((result) => result.failures.length)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in ${shots}`)
process.exit(failed.length ? 1 : 0)
