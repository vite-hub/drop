import { mkdir, readFile } from "node:fs/promises"
import { chromium, request } from "playwright"
import sharp from "sharp"
import { FACE_HOST, origin, PASSWORD, statePath } from "./local.mjs"
import { serveSite, SITE } from "./site.mjs"

const WIDTH = 1280
const HEIGHT = 800
const WAIT = 30_000
const out = new URL("../../public/shots/", import.meta.url).pathname
const failures = new URL("../../.cache/shots/", import.meta.url).pathname
const HOSTED = "https://drop.vitehub.dev"

const state = await readFile(statePath, "utf8")
  .then(JSON.parse)
  .catch(() => fail(`No seed at ${statePath}. Run \`pnpm shots\` to seed and capture together.`))

function fail(message) {
  console.error(`shots: ${message}`)
  process.exit(1)
}

const docFrame = async (page) =>
  (await page.locator("iframe[srcdoc]").first().elementHandle({ timeout: WAIT })).contentFrame()

const nextFrames = (target) =>
  target.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))")

async function settle(page) {
  await page.mouse.move(WIDTH - 2, 2)
  await page.evaluate(
    ([local, hosted]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.nodeValue.includes(local)) node.nodeValue = node.nodeValue.replaceAll(local, hosted)
      }
    },
    [origin.origin, HOSTED],
  )
  for (const frame of page.frames()) await frame.evaluate(() => document.fonts.ready.then(() => null))
  await nextFrames(page)
}

const visibleText = (locator) => locator.evaluate((node) => (node.checkVisibility() ? node.innerText : ""))

async function clipOf(locator) {
  const box = await locator.boundingBox({ timeout: WAIT })
  return { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) }
}

async function down(page, locator, pad) {
  const box = await locator.boundingBox({ timeout: WAIT })
  return { x: 0, y: 0, width: WIDTH, height: Math.min(HEIGHT, Math.ceil(box.y + box.height + pad)) }
}

async function openShare(page) {
  await page.locator('[data-usage="share"]').click({ timeout: WAIT })
  const dialog = page.getByRole("dialog", { name: "Share drop" })
  await dialog.waitFor({ timeout: WAIT })
  return dialog
}

const reviewRoot = (page) => page.locator("drop-review").evaluate((host) => host.shadowRoot.textContent)

const SHOTS = [
  {
    name: "comments",
    as: "ana",
    url: `/drops/${state.billing.id}`,
    async prepare(page) {
      await page.addStyleTag({ content: "[data-folder-nav] { display: none !important; }" })
      const frame = await docFrame(page)
      const cards = frame.locator("drop-comments .cr-card")
      await cards.nth(2).waitFor({ timeout: WAIT })
      await cards.first().click()
      await page.getByRole("dialog", { name: `Comment ${state.billing.comment}` }).waitFor({ timeout: WAIT })
    },
    async landmark(page) {
      const frame = await docFrame(page)
      const top = await frame.evaluate(() => window.scrollY)
      if (top !== 0) return `the doc is scrolled ${top}px, so its header is cut off`
      const pins = await frame.locator("drop-bubble").evaluateAll(
        (nodes) =>
          nodes.filter((node) => {
            const box = node.getBoundingClientRect()
            return node.checkVisibility() && box.top >= 0 && box.bottom <= window.innerHeight
          }).length,
      )
      if (pins !== 3) return `the doc shows ${pins} pinned comments, not 3`
      const thread = page.getByRole("dialog", { name: `Comment ${state.billing.comment}` })
      if (!(await thread.isVisible())) return `thread #${state.billing.comment} isn't open`
      const replies = (await thread.locator("[data-slot='comment-reply']").count()) - 1
      if (replies !== 2) return `the open thread shows ${replies} replies, not 2`
      const images = await frame
        .locator("drop-comments .cr-av")
        .evaluateAll((nodes) => nodes.filter((node) => !node.querySelector("img")).length)
      return images ? `${images} comment cards show initials instead of a picture` : null
    },
  },
  {
    name: "activity",
    as: "ana",
    url: `/drops/${state.billing.id}?changes=2`,
    async prepare(page) {
      await page.getByText("vs v1").waitFor({ timeout: WAIT })
      await page.keyboard.press("h")
      await page.getByText("First version").waitFor({ timeout: WAIT })
    },
    async landmark(page) {
      const header = await visibleText(page.getByText("vs v1").locator(".."))
      if (!/v2\s*vs v1\s*\+2\s*[−-]1/.test(header)) return `the diff header reads "${header}", not v2 vs v1 +2 −1`
      const added = await page.getByText("3. Freeze plan changes on Nov 2").count()
      if (!added) return "the diff doesn't show the added Rollout line"
      return (await page.getByText("First version").isVisible()) ? null : "the Activity panel isn't open"
    },
  },
  {
    name: "app",
    as: "ana",
    url: `/drops/${state.board}`,
    async prepare(page) {
      await page.addStyleTag({ content: "[data-folder-nav] { display: none !important; }" })
      const frame = page.frameLocator("iframe").first()
      await frame.getByRole("heading", { name: "Usage billing launch" }).waitFor({ timeout: WAIT })
    },
    async landmark(page) {
      const frame = page.frameLocator("iframe").first()
      const columns = await frame.locator(".board section").count()
      const cards = await frame.locator(".board article").count()
      return columns === 3 && cards === 17
        ? null
        : `the board shows ${columns} columns and ${cards} cards, not 3 and 17`
    },
  },
  {
    name: "folder",
    as: "ana",
    url: `/drops/${state.folder}`,
    async prepare(page, shot) {
      await page.getByRole("list", { name: "In Plans" }).getByText("Billing migration").waitFor({ timeout: WAIT })
      shot.clip = await down(page, page.getByText("Sam Rivera on Billing migration"), 40)
    },
    async landmark(page) {
      const items = await page.getByRole("list", { name: "In Plans" }).getByRole("listitem").count()
      if (items !== 4) return `Plans lists ${items} drops, not 4`
      return (await page.getByText("One doc per project. Goal, rollout, risks.").isVisible())
        ? null
        : "the folder's description isn't showing"
    },
  },
  {
    name: "agents",
    as: "ana",
    url: `/drops/${state.billing.id}`,
    async prepare(page, shot) {
      await page.evaluate(() => document.querySelector("#__nuxt").__vue_app__.$nuxt.$router.push("/agents"))
      await page.getByRole("tab", { name: "Claude Code" }).waitFor({ timeout: WAIT })
      const row = page.getByRole("button", { name: "Disconnect" })
      await row.waitFor({ timeout: WAIT })
      shot.clip = await down(page, row, 102)
    },
    async landmark(page) {
      const tabs = await page.getByRole("tab").allInnerTexts()
      for (const name of ["Claude Code", "Claude", "ChatGPT", "Codex", "Cursor", "VS Code"])
        if (!tabs.includes(name)) return `no ${name} tab (tabs: ${tabs.join(", ")})`
      if (await page.getByText("No agents yet").count()) return "the Connected list is empty"
      const icon = await page.locator('[data-slot="copy-button-icon"]').first().boundingBox()
      if (icon.width > 16) return `the copy icons render ${icon.width}px wide, unstyled`
      return (await page.getByText(`${HOSTED}/mcp`).first().isVisible()) ? null : "the MCP server URL isn't showing"
    },
  },
  {
    name: "skills",
    as: "ana",
    url: "/skills",
    async prepare(page, shot) {
      const links = page.getByRole("link", { name: "Read on GitHub" })
      await links.nth(2).waitFor({ timeout: WAIT })
      shot.clip = await down(page, links.nth(2), 19)
    },
    async landmark(page) {
      const skills = await page.getByRole("link", { name: "Read on GitHub" }).count()
      return skills >= 3 ? null : `the Skills page lists ${skills} skills`
    },
  },
  {
    name: "share",
    as: "ana",
    url: `/drops/${state.billing.id}`,
    async prepare(page, shot) {
      shot.clip = await clipOf(await openShare(page))
    },
    async landmark(page) {
      const dialog = page.getByRole("dialog", { name: "Share drop" })
      const access = dialog.getByRole("radiogroup", { name: "Who can open it" })
      if (!(await access.getByRole("radio", { name: "Team can edit" }).isChecked()))
        return "the Share popover lost its team access setting"
      if (!(await dialog.getByText("Team members can comment and edit Markdown together.").isVisible()))
        return "the team permission hint is missing"
      return (await dialog.getByRole("button", { name: "Copy link" }).isVisible()) ? null : "the copy button is missing"
    },
  },
  {
    name: "search",
    as: "ana",
    url: `/drops/${state.folder}`,
    async prepare(page, shot) {
      await page.getByRole("list", { name: "In Plans" }).waitFor({ timeout: WAIT })
      await page.keyboard.press("ControlOrMeta+k")
      const dialog = page.getByRole("dialog")
      await dialog.waitFor({ timeout: WAIT })
      await page.keyboard.type("invoice")
      await dialog.getByText("Billing migration").waitFor({ timeout: WAIT })
      const box = await clipOf(dialog)
      const chips = await dialog.getByText("Link", { exact: true }).boundingBox()
      shot.clip = { ...box, height: Math.ceil(chips.y + chips.height + 14 - box.y) }
    },
    async landmark(page) {
      const dialog = page.getByRole("dialog")
      const found = await dialog.getByRole("option").allInnerTexts()
      return found.some((text) => text.startsWith("Billing migration") && /invoice/i.test(text))
        ? null
        : `the palette found ${JSON.stringify(found)}`
    },
  },
  {
    name: "site",
    as: "ana",
    url: `${SITE}/pricing`,
    async before(context) {
      await serveSite(context)
      const post = async (path, data) => {
        const response = await context.request.post(new URL(path, origin).href, {
          headers: { origin: origin.origin },
          data,
        })
        if (!response.ok()) fail(`POST ${path} answered ${response.status()}`)
        return response.json()
      }
      const { sites } = await post("/api/review/sites", { origin: SITE })
      const token = await post("/api/review/token", { origin: SITE, choice: sites[0].choice })
      await context.addInitScript(
        ([key, value]) => {
          sessionStorage.setItem(key, value)
          const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
          Element.prototype.attachShadow = function (init) {
            return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
          }
        },
        [`drop-review:${origin.origin}`, JSON.stringify(token)],
      )
    },
    async prepare(page) {
      const pins = page.locator("drop-review button.pin")
      await pins.nth(1).waitFor({ timeout: WAIT })
      const price = await page.locator(".toggle").boundingBox()
      const boxes = await pins.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
      const nearest = boxes
        .map((box, index) => ({ index, far: Math.hypot(box.x - price.x, box.y - price.y) }))
        .sort((a, b) => a.far - b.far)[0]
      await pins.nth(nearest.index).click()
      await page.waitForFunction(
        () => document.querySelector("drop-review").shadowRoot.textContent.includes("It goes behind a flag"),
        null,
        { timeout: WAIT },
      )
    },
    async landmark(page) {
      const pins = await page.locator("drop-review button.pin").count()
      if (pins !== 2) return `the page shows ${pins} pins, not 2`
      const text = await reviewRoot(page)
      if (!text.includes("hide the 15% until finance signs off")) return "Ben's note isn't open"
      return text.includes("It goes behind a flag") ? null : "Ana's reply isn't showing"
    },
  },
]

const sessions = new Map()
async function sessionOf({ email }) {
  if (sessions.has(email)) return sessions.get(email)
  const context = await request.newContext()
  const response = await context.post(new URL("/api/auth/sign-in/email", origin).href, {
    headers: { origin: origin.origin },
    data: { email, password: PASSWORD },
  })
  if (!response.ok()) fail(`Signing in as ${email} answered ${response.status()}. Seed this Drop first.`)
  sessions.set(email, await context.storageState())
  await context.dispose()
  return sessions.get(email)
}

async function landmarks(page, shot, errors) {
  const missing = await shot.landmark(page)
  if (missing) return missing
  if (errors.length) return `the page threw: ${errors[0]}`
  const toasts = await page.locator("[data-sonner-toast], [role='alert']").filter({ visible: true }).count()
  return toasts ? `${toasts} toast or alert on the page` : null
}

const only = process.env.SHOTS?.split(",").map((name) => name.trim())
await Promise.all([mkdir(out, { recursive: true }), mkdir(failures, { recursive: true })])
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks"] })
let failed = 0
for (const shot of SHOTS) {
  if (only && !only.includes(shot.name)) continue
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 2,
    locale: "en-US",
    timezoneId: "UTC",
    colorScheme: "light",
    reducedMotion: "reduce",
    storageState: await sessionOf(state.people[shot.as]),
  })
  await context.addCookies([
    { name: "drop-sidebar-nav", value: encodeURIComponent(JSON.stringify({ collapsed: true })), url: origin.origin },
  ])
  await context.route(`${FACE_HOST}/*.svg`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: state.faces[new URL(route.request().url()).pathname.slice(1, -4)],
    }),
  )
  await shot.before?.(context)
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.clock.install({ time: state.at + 2 * 60_000 })
  try {
    await page.goto(new URL(shot.url, origin).href)
    if (shot.url.startsWith("/"))
      await page.waitForFunction(
        () => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false,
        null,
        { timeout: WAIT },
      )
    await page.waitForLoadState("networkidle")
    await shot.prepare(page, shot)
    await settle(page)
    const missing = await landmarks(page, shot, errors)
    if (missing) {
      await page.screenshot({ path: `${failures}${shot.name}.failed.png` })
      throw new Error(`${missing}. What it saw: .cache/shots/${shot.name}.failed.png`)
    }
    const png = await page.screenshot({
      animations: "disabled",
      caret: "hide",
      ...(shot.clip ? { clip: shot.clip } : {}),
    })
    const webp = await sharp(png).webp({ quality: 86 }).toFile(`${out}${shot.name}.webp`)
    const small = await sharp(png)
      .resize(Math.round(webp.width / 2), Math.round(webp.height / 2))
      .png({ compressionLevel: 9 })
      .toFile(`${out}${shot.name}.png`)
    console.log(
      `PASS ${shot.name}: public/shots/${shot.name}.webp (${webp.width}x${webp.height}), .png (${small.width}x${small.height})`,
    )
  } catch (error) {
    failed++
    console.error(`FAIL ${shot.name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`)
  } finally {
    await context.close()
  }
}
await browser.close()
if (failed) fail(`${failed} shot${failed === 1 ? "" : "s"} failed`)
