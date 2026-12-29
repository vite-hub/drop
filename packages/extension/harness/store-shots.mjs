import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { DROP, startDrop } from "./drop.mjs"
import { PORT } from "./server.mjs"

const extension = fileURLToPath(new URL("../.output-e2e/chrome-mv3", import.meta.url))
const shots = fileURLToPath(new URL("../../../public/shots/extension/", import.meta.url))
const headless = process.env.DROP_E2E_HEADED !== "1"
const SIZE = { width: 1280, height: 800 }
const WIKI = "https://en.wikipedia.org/wiki/Transformer_(deep_learning)"
const PDF = "https://arxiv.org/pdf/1706.03762"
const JIRA = "https://jira.atlassian.com/browse/JRACLOUD-97846"
const GITHUB = "https://github.com/vuejs/core/blob/main/README.md"
const REVIEWS = {
  [WIKI]: { id: "review-notes", name: "Research notes", access: "Team" },
  [PDF]: { id: "review-notes", name: "Research notes", access: "Team" },
  [JIRA]: { id: "review-triage", name: "Bug triage", access: "Team" },
  [GITHUB]: { id: "review-docs", name: "Docs review", access: "Team" },
}
const STORE_DROP = "https://drop.vitehub.dev"
const QUIET = "#siteNotice, #centralNotice, .cn-fundraising, .frb, .ambox, .mwe-popups { display: none !important; }"
const JIRA_QUIET = "#announcement-banner, .aui-banner, [role=banner] .aui-message { display: none !important; }"
const READER = { name: "Ana Costa", email: "ana.costa@acme.test" }
const AVATAR = "https://avatars.githubusercontent.com/u/1"
const FACE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#fde2c8"/><path d="M17 30c0-12 6-18 15-18s15 6 15 18v16H17z" fill="#2b1d16"/><path d="M8 64c2-12 11-18 24-18s22 6 24 18z" fill="#3b5bdb"/><rect x="27" y="36" width="10" height="12" rx="4" fill="#c68a62"/><circle cx="32" cy="29" r="12" fill="#c68a62"/><path d="M19 28c0-9 5-15 13-15s13 6 13 15c-4-6-9-8-13-8s-9 2-13 8z" fill="#2b1d16"/></svg>`

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })

mkdirSync(shots, { recursive: true })
const { fake, local } = await startDrop()
fake.options.reader = { ...READER, image: AVATAR }
for (const [url, review] of Object.entries(REVIEWS)) fake.reviews.set(new URL(url).origin, [review])
const dropServer = await listen(
  createServer((req, res) => local(req, res, new URL(req.url, DROP))),
  PORT,
)
const profile = mkdtempSync(join(tmpdir(), "drop-store-shots-"))
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless,
  viewport: SIZE,
  deviceScaleFactor: 1,
  colorScheme: "light",
  locale: "en-US",
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    "--enable-unsafe-extension-debugging",
    "--lang=en-US",
  ],
})

await context.route(`${AVATAR}*`, (route) => route.fulfill({ contentType: "image/svg+xml", body: FACE }))

const written = []
const button = (page, name) => page.getByRole("button", { name, exact: true })
const moreItem = async (ui, item) => {
  await ui.getByRole("button", { name: "More", exact: true }).click()
  await ui.locator(`[data-item=${item}]`).click()
}

async function shot(page, name, options = {}) {
  await page.waitForTimeout(300)
  const path = join(shots, `${name}.png`)
  await page.screenshot({ path, ...options })
  written.push(path)
}

async function compose({ page, ui }, at, words) {
  const box = typeof at === "string" ? await page.locator(at).first().boundingBox() : at
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await ui.locator(".draw:not([hidden])").waitFor()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await ui.getByRole("textbox", { name: "Comment" }).fill(words)
}

async function send(site, at, words) {
  await compose(site, at, words)
  await site.ui.getByRole("button", { name: "Send" }).click()
  await site.ui.locator(".pop").waitFor({ state: "hidden" })
  await site.ui.getByText(/^Sent as #/).waitFor({ state: "hidden", timeout: 20_000 })
}

async function stroke(page, points) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 4 })
  await page.mouse.up()
}
const ring = ({ x, y, width, height }, pad = 10) =>
  Array.from({ length: 37 }, (_, i) => {
    const turn = (i / 32) * 2 * Math.PI
    return [x + width / 2 + (width / 2 + pad) * Math.cos(turn), y + height / 2 + (height / 2 + pad) * Math.sin(turn)]
  })
async function mark(site) {
  await moreItem(site.ui, "mark")
  await site.ui.locator(".paint:not([hidden])").waitFor()
}

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  const id = new URL(worker.url()).host
  const welcomeUrl = `chrome-extension://${id}/welcome.html`
  let welcome = context.pages().find((page) => page.url() === welcomeUrl)
  for (let tries = 0; !welcome && tries < 50; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    welcome = context.pages().find((page) => page.url() === welcomeUrl)
  }
  if (!welcome) throw new Error("The welcome tab didn't open.")
  await welcome.setViewportSize(SIZE)
  await welcome.waitForSelector("h1")

  await button(welcome, "Choose a Drop").click()
  await button(welcome, "Continue").click()
  await welcome.getByText("Connect to your Drop").waitFor()
  await button(welcome, "Skip for now").click()
  await welcome.getByRole("heading", { name: "Try Drop without connecting" }).waitFor()

  async function background(type, payload = {}) {
    const reply = await welcome.evaluate(
      ([kind, fields]) => chrome.runtime.sendMessage({ ...fields, type: kind }),
      [type, payload],
    )
    if (!reply?.ok) throw new Error(`${type}: ${reply?.error}`)
    return reply.value
  }
  await background("deployment.set", { drop: DROP })
  const linked = await background("link.start")
  if (!linked.ok) throw new Error(`not linked: ${linked.problem} ${linked.detail}`)

  async function open(url, prepare = async () => {}) {
    const page = await context.newPage()
    await page.goto(url, { waitUntil: "load" })
    await prepare(page)
    await page.bringToFront()
    const cdp = await context.browser().newBrowserCDPSession()
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] })
    const tab = targetInfos.find((info) => info.url.startsWith(new URL(url).origin))
    await cdp.send("Extensions.triggerAction", { id, targetId: tab.targetId })
    await cdp.detach()
    const ui = page.locator("drop-review")
    await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
    for (const popup of context.pages().filter((other) => other.url().endsWith("/popup.html"))) await popup.close()
    await page.bringToFront()
    return { page, ui }
  }

  const wiki = await open(WIKI, (page) => page.addStyleTag({ content: QUIET }))
  await send(wiki, "#mw-content-text figure img", "Redraw this diagram for slide 4 of my talk.")
  await send(wiki, '#mw-content-text p a:text-is("attention")', "Section 3.2 of the paper explains this better.")
  await send(wiki, "#mw-content-text p b", "Use this definition in the report's intro.")
  await wiki.ui.locator(".pin").nth(2).click()
  await wiki.ui.locator(".thread:not([hidden])").waitFor()
  await shot(wiki.page, "wiki-comment")
  await wiki.page.keyboard.press("Escape")
  await wiki.page.waitForTimeout(300)
  await moreItem(wiki.ui, "comments")
  await shot(wiki.page, "wiki-list")
  await moreItem(wiki.ui, "comments")

  const pdf = await open(PDF)
  await pdf.page.waitForTimeout(2_000)
  await mark(pdf)
  await stroke(pdf.page, ring({ x: 640, y: 250, width: 300, height: 36 }, 14))
  await stroke(pdf.page, [
    [776, 716],
    [1004, 716],
  ])
  await shot(pdf.page, "pdf-mark")
  await pdf.page.keyboard.press("Escape")

  const jira = await open(JIRA, async (page) => {
    await page.addStyleTag({ content: JIRA_QUIET })
    await page
      .getByRole("button", { name: "Reject all cookies" })
      .click({ timeout: 5_000 })
      .catch(() => {})
  })
  await send(jira, 'h3:text-is("Steps to Reproduce")', "Reproduced on Chrome and Firefox; step 2 is enough.")
  await send(jira, "#priority-val", "Raise to Medium: support had three more reports this week.")
  await jira.ui.locator(".pin").nth(1).click()
  await jira.ui.locator(".thread:not([hidden])").waitFor()
  await shot(jira.page, "jira-comment")
  await jira.page.keyboard.press("Escape")

  const github = await open(GITHUB, async (page) => {
    await page
      .locator("article.markdown-body")
      .first()
      .evaluate((node) => scrollTo(0, node.getBoundingClientRect().top + scrollY - 80))
  })
  await send(github, "article.markdown-body h2", "Add the install command here, not only a link.")
  await send(github, "article.markdown-body p", "Link the migration guide from Vue 2 here.")
  await github.ui.locator(".pin").nth(1).click()
  await github.ui.locator(".thread:not([hidden])").waitFor()
  await shot(github.page, "github-comment")
  await github.page.keyboard.press("Escape")

  await wiki.page.bringToFront()
  await wiki.page.mouse.move(SIZE.width - 40, 40)
  await wiki.page.waitForTimeout(300)
  const page = (await wiki.page.screenshot()).toString("base64")
  await worker.evaluate(
    async ([drop, reader]) => {
      const { links, drop: previous } = await chrome.storage.local.get(["links", "drop"])
      await chrome.storage.local.set({ drop, links: { [drop]: { ...links[previous], drop, ...reader } } })
    },
    [STORE_DROP, READER],
  )
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 320, height: 300 })
  await popup.addInitScript((origin) => {
    const query = chrome.tabs.query.bind(chrome.tabs)
    chrome.tabs.query = async (filter) =>
      filter?.active ? (await query({ url: `${origin}/*` })).slice(0, 1) : query(filter)
  }, new URL(WIKI).origin)
  await popup.goto(`chrome-extension://${id}/popup.html`)
  await popup.getByTestId("account").waitFor()
  await popup.waitForTimeout(300)
  const height = await popup.evaluate(() => document.querySelector("main").getBoundingClientRect().height)
  const panel = (await popup.screenshot({ clip: { x: 0, y: 0, width: 320, height: Math.ceil(height) } })).toString(
    "base64",
  )
  await popup.close()

  const frame = await context.newPage()
  await frame.setContent(
    `<body style="margin:0;width:${SIZE.width}px;height:${SIZE.height}px;overflow:hidden;position:relative">` +
      `<img src="data:image/png;base64,${page}" style="display:block">` +
      `<img src="data:image/png;base64,${panel}" style="position:absolute;top:8px;right:24px;border-radius:8px;` +
      `box-shadow:0 0 0 1px rgba(0,0,0,.08),0 12px 32px rgba(0,0,0,.18)"></body>`,
  )
  await shot(frame, "popup")
  console.log(written.join("\n"))
} finally {
  await context.close()
  dropServer.close()
  rmSync(profile, { recursive: true, force: true })
}
