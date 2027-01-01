import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/phone-sheet.mjs opens a doc on a phone, against a local Drop built for VPS
// and served with DROP_TEST_SIGNIN=true (email sign-up). The page must open at its final size, a finger in the middle of
// the page scrolls it, and one that starts in the bottom 15% of the screen pulls the chat up and follows it.
// SHOTS=<dir> saves a screenshot of each place and VIDEO=<dir> a recording. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 30_000
const VIEWPORT = { width: 390, height: 844 }
// How far the page may move while it loads, as a layout shift score. The page itself scores 0, and the bar that
// changed height on load scored 0.012. The doc is held to its window's size alone: its text moves a little when its
// web font arrives, by an amount that depends on the machine's fallback font (0.0006 here, 0.0097 in CI).
const SHIFT = 0.002

const browser = await chromium.launch()
const context = await browser.newContext({
  isMobile: true,
  hasTouch: true,
  viewport: VIEWPORT,
  deviceScaleFactor: 2,
  ...(process.env.VIDEO ? { recordVideo: { dir: process.env.VIDEO, size: VIEWPORT } } : {}),
})
let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
}

async function api(path, body, method = body ? "POST" : "GET") {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method,
    headers: { origin: origin.origin },
    ...(body ? { data: body } : {}),
  })
  const text = await response.text()
  if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

await api("/api/auth/sign-up/email", {
  name: "Sheet",
  email: `sheet-${crypto.randomUUID()}@example.test`,
  password: "phone-sheet-password",
})
const body = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the body.`).join("\n\n")
const command = `npm access grant read-write ${Array.from({ length: 12 }, (_, i) => `@scope/package-${i}`).join(" ")}`
const drop = await api("/api/drops", {
  filename: "Sheet.md",
  title: "Sheet",
  content: `# Sheet\n\n\`\`\`sh\n${command}\n\`\`\`\n\n::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::\n\n${body}\n`,
})

await api(`/api/drops/${drop.id}`, { share: "public_comment" }, "PATCH")

// Every layout shift, and every size the window and Drop's bar at the bottom took, from the first frame of the top page
// and of the doc. A bar that grows squeezes the doc's frame without moving anything, so a layout shift alone misses it.
function watchLoad() {
  const mine = { shift: 0, moved: [], sizes: { window: [], bar: [], pill: [] } }
  window.__load = mine
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue
      mine.shift += entry.value
      for (const source of entry.sources ?? []) {
        const node = source.node
        mine.moved.push(node instanceof Element ? `${node.tagName.toLowerCase()}.${node.className}`.slice(0, 80) : "?")
      }
    }
  }).observe({ type: "layout-shift", buffered: true })
  const size = (name, width, height) => {
    const now = `${Math.round(width)}x${Math.round(height)}`
    if (width && height && mine.sizes[name].at(-1) !== now) mine.sizes[name].push(now)
  }
  // Before its first paint a page has no viewport or styles yet, and nobody sees the sizes it has then.
  const read = () => {
    if (performance.now() < 20_000) requestAnimationFrame(read)
    if (!performance.getEntriesByType("paint").length) return
    size("window", innerWidth, innerHeight)
    for (const [name, selector] of [
      ["bar", ".review-dock"],
      ["pill", ".review-toolbar"],
    ]) {
      const box = document.querySelector(selector)?.getBoundingClientRect()
      if (box) size(name, box.width, box.height)
    }
  }
  read()
}
const doc = (page) => page.frames().find((frame) => frame !== page.mainFrame() && !frame.isDetached())
/** Opens the doc as `who`, on a slow phone, and checks that nothing moved or changed size on the way. */
async function loads(page, who, path, ready, parts) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
  await page.goto(new URL(path, origin).href, { timeout: WAIT, waitUntil: "domcontentloaded" })
  await ready.waitFor({ timeout: WAIT })
  await page.frameLocator("iframe").first().locator("h1").waitFor({ timeout: WAIT })
  // The viewer keeps a socket open, so the network never goes idle: late chunks get a fixed time to land.
  await page.waitForTimeout(4000)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
  await cdp.detach()
  for (const [name, frame] of [
    ["the page", page.mainFrame()],
    ["the doc", doc(page)],
  ]) {
    const load = await frame.evaluate(() => window.__load)
    if (frame === page.mainFrame())
      check(
        load.shift <= SHIFT,
        `${who}: ${name} does not move while it loads (${load.shift.toFixed(4)} ${load.moved})`,
      )
    for (const part of frame === page.mainFrame() ? ["window", ...parts] : ["window"])
      check(
        load.sizes[part].length === 1,
        `${who}: ${name} keeps its ${part} at one size while it loads (${load.sizes[part].join(" > ")})`,
      )
  }
}

const guests = await browser.newContext({ isMobile: true, hasTouch: true, viewport: VIEWPORT, deviceScaleFactor: 2 })
await guests.addInitScript(watchLoad)
const guest = await guests.newPage()
const requested = new Set()
guest.on("request", (request) => requested.add(new URL(request.url()).pathname))
await loads(guest, "signed out", `/d/${drop.id}`, guest.getByRole("button", { name: "Answer the question" }), [
  "bar",
  "pill",
])
const manifest = JSON.parse(await readFile(new URL("../../.output/public/manifest.json", import.meta.url), "utf8"))
for (const chunk of Object.values(manifest)) {
  if (
    ["dashboard", "docs", "SearchPalette", "SiteModal", "FolderModal", "MoveModal", "ReleaseModal"].includes(chunk.name)
  )
    check(!requested.has(`/${chunk.file}`), `signed out: reading a doc skips ${chunk.name}`)
}
await guests.close()

await context.addInitScript(watchLoad)
const page = await context.newPage()
const shot = async (name) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }))
const lip = page.locator("[data-phone-lip]")
const inboxRequests = new Set()
page.on("request", (request) => inboxRequests.add(new URL(request.url()).pathname))
await loads(page, "in Inbox", `/inbox?drop=${drop.id}`, lip, ["bar"])
const palette = Object.values(manifest).find((chunk) => chunk.name === "SearchPalette")
check(palette && inboxRequests.has(`/${palette.file}`), "Inbox prefetches search before the palette opens")
await loads(page, "signed in", `/drops/${drop.id}`, lip, ["bar"])
await shot("1-rest")

check(
  await page
    .getByRole("textbox")
    .count()
    .then((count) => count === 0),
  "no text field shows until the chat is open",
)
check(await page.getByRole("button", { name: /Toggle panel|Open panel|Close panel/ }).isHidden(), "no panel button")

const cdp = await context.newCDPSession(page)
const touch = (type, x, y) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
/** A finger from one height to another, through the frame, as a phone sends it; `midway` runs while it is still down. */
async function drag(from, to, { steps = 12, gap = 16, midway } = {}) {
  const x = VIEWPORT.width / 2
  await touch("touchStart", x, from)
  for (let step = 1; step <= steps; step++) {
    await touch("touchMove", x, from + ((to - from) * step) / steps)
    await page.waitForTimeout(gap)
    if (step === Math.round(steps / 2)) await midway?.()
  }
  await touch("touchEnd")
}
const sheet = () =>
  page.evaluate(() => {
    const review = document.querySelector("#drop-review")
    const panel = review.querySelector('[data-slot="workbench-panel"]')
    return {
      top: Math.round(panel.getBoundingClientRect().top),
      open: review.hasAttribute("data-panel-open"),
      tab: panel.querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab,
      held: review.hasAttribute("data-sheet-held"),
      shown: getComputedStyle(panel).visibility === "visible",
    }
  })
async function rests(open) {
  const end = Date.now() + WAIT
  while (Date.now() < end) {
    const now = await sheet()
    if (now.open === open && !now.held && now.shown === open) return true
    await page.waitForTimeout(100)
  }
  return false
}
const scrolled = () => doc(page).evaluate(() => scrollY)

await drag(500, 250)
await page.waitForTimeout(500)
check((await scrolled()) > 100, "a finger in the middle of the page scrolls it")
check(await rests(false), "and leaves the chat closed")

const before = await scrolled()
let midway
await drag(VIEWPORT.height - 54, 400, {
  steps: 20,
  gap: 20,
  midway: async () => {
    midway = await sheet()
    await shot("2-pull")
  },
})
check(
  midway.held && midway.top > 500 && midway.top < 700,
  `a pull from the bottom 15% follows the finger (${midway.top})`,
)
check(midway.tab === "chat", "the pull shows Chat under the finger")
check(await rests(true), "and lets go into an open sheet")
check((await scrolled()) === before, "without scrolling the page under it")
check((await sheet()).tab === "chat", "the sheet opens directly to Chat")
await page.getByRole("log", { name: "Chat" }).waitFor({ state: "visible", timeout: WAIT })
check(
  await page.evaluate(() => !document.activeElement?.matches("textarea, input, [contenteditable]")),
  "the keyboard stays down until a field is tapped",
)
await shot("3-chat")

for (const name of ["All comments", "Tools"]) {
  await page.getByRole("button", { name: "Open tab" }).tap()
  await page.getByRole("menuitem", { name }).tap()
  const tab = page.getByRole("tab", { name })
  await tab.tap()
  const box = await tab.boundingBox()
  check(box.height >= 44, `${name} is a 44px target (${box.height})`)
  await page.waitForTimeout(300)
  await shot(`4-${name.split(" ").pop().toLowerCase()}`)
}
check(
  await page.locator("[data-phone-actions]").getByRole("button").first().isVisible(),
  "Actions lists what the drop can do",
)

await drag(22, 500, { steps: 10 })
check(await rests(false), "a drag down from the sheet's top edge closes it")
await lip.tap()
check(await rests(true), "a tap on the bottom edge opens it")
check((await sheet()).tab === "chat", "a tap reopens Chat even after leaving Actions selected")
await page.getByRole("button", { name: "Close", exact: true }).tap()
check(await rests(false), "Close closes it")
await drag(VIEWPORT.height - 44, VIEWPORT.height - 84, { steps: 6, gap: 30 })
check(await rests(false), "a short pull falls back")
await drag(VIEWPORT.height - 44, VIEWPORT.height - 204, { steps: 4, gap: 12 })
check(await rests(true), "a quick flick opens it")
await shot("5-end")

await context.close()
await browser.close()
if (failed) process.exit(1)
