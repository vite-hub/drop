import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/app-window.mjs installs a local Drop as an app in the Chrome on this
// computer, in a profile of its own, and checks its tabs and the links it takes over. Stay at the computer: when Chrome
// asks whether the app may open web+drop links, check Remember and press Allow within a minute. Drop runs as built for VPS with
// DROP_TEST_SIGNIN=true (email sign-up) on an empty database. It opens windows: only a headed Chrome has app windows. A link from another
// program is Chrome started again with the link, as the system does. CHROME=<path> names the Chrome to start and
// SHOTS=<dir> saves screenshots. Let it finish: it uninstalls the app at the end, and an app left behind keeps its
// shortcuts and answers `web+drop:` links, so the system asks which app to use. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 15_000
const ASK_MS = 60_000
const RUN_MS = 150_000
const profile = await mkdtemp(join(tmpdir(), "drop-app-window-"))
const at = (path) => new URL(path, origin).href
const app = { manifestId: at("/") }

let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
}

const executable =
  process.env.CHROME ??
  {
    darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    win32: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  }[process.platform] ??
  "/opt/google/chrome/chrome"

// Chrome asks twice, once each: whether the page may open the app, answered here, and whether the app may open
// `web+drop:` links, which only its own window can answer.
const start = () =>
  chromium.launchPersistentContext(profile, {
    executablePath: executable,
    headless: false,
    viewport: null,
    args: ["--window-size=1200,800"],
  })
let context = await start()
await context.close()
const preferences = join(profile, "Default", "Preferences")
const settings = JSON.parse(await readFile(preferences, "utf8"))
settings.protocol_handler = { allowed_origin_protocol_pairs: { [origin.origin]: { "web+drop": true } } }
await writeFile(preferences, JSON.stringify(settings))
context = await start()

async function until(what, condition, ms = WAIT) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await condition().catch(() => false)
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  console.log(`     waited for ${what}`)
  return false
}
async function api(path, body) {
  const response = await context.request.post(at(path), { headers: { origin: origin.origin }, data: body })
  if (!response.ok()) throw new Error(`${path} answered ${response.status()}: ${(await response.text()).slice(0, 200)}`)
  return response.json()
}
const inApp = (page) => page.evaluate(() => matchMedia("(display-mode: standalone)").matches).catch(() => false)
async function appWindows() {
  const found = []
  for (const page of context.pages()) if (await inApp(page)) found.push(page)
  return found
}
context.setDefaultTimeout(WAIT)
const cdp = await context.newCDPSession(context.pages()[0])
const fromOutside = (path) => execFile(executable, [`--user-data-dir=${profile}`, at(path)], () => {})

async function run() {
  await api("/api/auth/sign-up/email", {
    name: "App",
    email: `app-${crypto.randomUUID()}@example.test`,
    password: "app-window-password",
  })
  const drops = {}
  for (const title of ["Alpha", "Bravo", "Charlie", "Delta"])
    drops[title] = await api("/api/drops", {
      filename: `${title}.${title === "Charlie" ? "html" : "md"}`,
      title,
      content: title === "Charlie" ? "<h1>Charlie</h1><button>Press</button>" : `# ${title}\n\nThe ${title} doc.\n`,
    })
  await context.addCookies([{ name: "drop-drops-view", value: "recent", url: origin.origin }])
  const [browserTab] = context.pages()
  await browserTab.goto(at("/drops"))
  check(!(await browserTab.locator("nav[aria-label='Open tabs']").count()), "a browser tab has no tabs of Drop's own")

  await cdp.send("PWA.install", { ...app, installUrlOrBundleUrl: at("/drops") })
  await cdp.send("PWA.changeAppUserSettings", { ...app, displayMode: "standalone" })
  await cdp.send("PWA.launch", app)
  const page = await until("the app's window", async () => (await appWindows())[0])
  const tabs = page.locator("nav[aria-label='Open tabs'] li")
  const titles = async () => (await tabs.allTextContents()).map((text) => text.trim()).join(" | ")
  const current = async () => (await page.locator("nav[aria-label='Open tabs'] [aria-current]").textContent())?.trim()
  const shows = (list, active) =>
    until(`${list}, on ${active}`, async () => (await titles()) === list && (await current()) === active).then(
      async (ok) => ok || (console.log(`     found ${await titles()}, on ${await current()}`), false),
    )
  const shot = async (name) =>
    process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }).catch(() => {})

  await tabs.first().waitFor({ timeout: WAIT })
  check((await tabs.count()) === 1, "the app opens with one tab")
  const row = (title) => page.locator("li[data-id] a").filter({ hasText: title }).first()
  const modifier = process.platform === "darwin" ? "Meta" : "Control"
  await row("Alpha").click({ modifiers: [modifier] })
  check(await shows("Drops | Alpha", "Drops"), "Ctrl+click opens a drop in a tab behind")
  await tabs.nth(1).getByRole("link").click()
  await page.waitForURL(`**/${drops.Alpha.id}**`)
  check(await shows("Drops | Alpha", "Alpha"), "a click on the tab opens its drop")
  await page.goBack()
  check(await shows("Drops | Alpha", "Drops"), "Back returns to the tab before")
  await page.goForward()
  check(await shows("Drops | Alpha", "Alpha"), "Forward returns to the drop's tab")
  await page.reload({ waitUntil: "domcontentloaded" })
  check(await shows("Drops | Alpha", "Alpha"), "a reload keeps the tabs")
  await shot("two-tabs")

  // On Windows the app's launcher crashes until Chrome has written this file, a while after a new profile's first start.
  if (process.platform === "win32")
    await until("Chrome's launcher", () => access(join(profile, "Last Browser")).then(() => true), ASK_MS)
  const before = context.pages().length
  fromOutside(`/d/${drops.Bravo.id}`)
  console.log("     Chrome asks whether the app may open web+drop links: check Remember and press Allow")
  await until("the answer", async () => (await tabs.count()) === 3, ASK_MS)
  check(await shows("Drops | Alpha | Bravo", "Bravo"), "a link from another program opens in a tab of the open app")
  check(
    await until("the browser tab to close", async () => context.pages().length === before),
    "its browser tab closes",
  )
  check((await appWindows()).length === 1, "the app keeps one window")
  // Nobody touched Chrome since the last link, so it holds this one until a click.
  fromOutside(`/d/${drops.Alpha.id}`)
  const held = await until("the held link's browser tab", async () =>
    context.pages().find((item) => item !== page && item.url().includes(drops.Alpha.id)),
  )
  await held.getByRole("button", { name: "Open it there" }).click()
  check(
    await shows("Drops | Alpha | Bravo", "Alpha"),
    "a second link in a row waits for a click, then goes to the tab its drop has",
  )
  await browserTab.goto("about:blank")
  await browserTab.setContent(`<a target="_blank" rel="noopener" href="${at(`/d/${drops.Charlie.id}`)}">go</a>`)
  await browserTab.click("a")
  check(await shows("Drops | Alpha | Bravo | Charlie", "Charlie"), "a link clicked on a web page opens in a tab too")
  await shot("four-tabs")

  await page.frameLocator("iframe").first().getByRole("button", { name: "Press" }).click()
  check(await page.evaluate(() => document.activeElement?.tagName === "IFRAME"), "a click in a page focuses its frame")
  await page.keyboard.press(`${modifier}+w`)
  check(await shows("Drops | Alpha | Bravo", "Bravo"), "Ctrl+W in a page closes its tab, not the window")
  await page.keyboard.press("Control+Tab")
  check(await shows("Drops | Alpha | Bravo", "Drops"), "Ctrl+Tab goes round to the first tab")
  await page.getByRole("button", { name: "Close Alpha" }).click()
  check(await shows("Drops | Bravo", "Drops"), "closing a tab behind leaves the page alone")
  await page.keyboard.press(`${modifier}+t`)
  check(await shows("Drops | Bravo | Drops", "Drops"), "Ctrl+T opens the drops in a new tab")

  await page.getByRole("button", { name: "Account menu" }).click()
  await shot("setting")
  await page.getByRole("switch", { name: "Open links in the app" }).click()
  await page.keyboard.press("Escape")
  fromOutside(`/d/${drops.Delta.id}`)
  const kept = await until("a browser tab with Delta", async () =>
    context.pages().find((item) => item !== page && /\/delta$/i.test(item.url())),
  )
  await new Promise((resolve) => setTimeout(resolve, 2000))
  check(
    kept && !kept.isClosed() && (await titles()) === "Drops | Bravo | Drops",
    "with the setting off, a link stays in the browser",
  )

  const isolated = async () =>
    (await tabs.count()) === 1 &&
    !(await titles()).includes("Bravo") &&
    !(await page.evaluate(() => sessionStorage.getItem("drop-app-tabs") ?? "")).includes(drops.Bravo.id)
  await page.getByRole("button", { name: "Account menu" }).click()
  await page.getByRole("menuitem", { name: "Sign out" }).click()
  await page.waitForURL(at("/home"))
  check(await isolated(), "signing out clears background tabs and their stored links")
  await page.reload()
  await tabs.first().waitFor()
  check(await isolated(), "a reload after sign-out cannot restore the private tab")
  await api("/api/auth/sign-up/email", {
    name: "Second",
    email: `second-${crypto.randomUUID()}@example.test`,
    password: "app-window-password",
  })
  await page.goto(at("/drops"))
  await tabs.first().waitFor()
  check(await isolated(), "another account starts with its own tabs")
}

try {
  await Promise.race([
    run(),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Not done in ${RUN_MS / 1000} s`)), RUN_MS)),
  ])
} catch (error) {
  failed++
  console.error(error)
  if (process.env.SHOTS)
    for (const [index, page] of (await appWindows()).entries())
      await page.screenshot({ path: join(process.env.SHOTS, `failed-${index}.png`) }).catch(() => {})
} finally {
  await cdp.send("PWA.uninstall", app).catch(() => {})
  // Chrome answers before it has removed the shortcuts.
  await new Promise((resolve) => setTimeout(resolve, 2000))
  await context.close().catch(() => {})
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {})
}
process.exit(failed ? 1 : 0)
