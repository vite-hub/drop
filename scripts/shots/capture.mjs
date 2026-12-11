import { mkdir, readFile } from "node:fs/promises"
import { chromium } from "playwright"
import sharp from "sharp"
import { origin, PASSWORD, statePath } from "./local.mjs"

const WIDTH = 1280
const HEIGHT = 800
const WAIT = 30_000
const out = new URL("../../public/shots/", import.meta.url).pathname
const failures = new URL("../../.cache/shots/", import.meta.url).pathname

const state = await readFile(statePath, "utf8")
  .then(JSON.parse)
  .catch(() => fail(`No seed at ${statePath}. Run \`pnpm shots:seed\` against ${origin.origin} first.`))

function fail(message) {
  console.error(`shots: ${message}`)
  process.exit(1)
}

const docFrame = async (page) =>
  (await page.locator("iframe[srcdoc]").first().elementHandle({ timeout: WAIT })).contentFrame()

const nextFrames = (target) =>
  target.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

async function settle(page) {
  await page.mouse.move(WIDTH - 2, 2)
  for (const frame of page.frames()) await frame.evaluate(() => document.fonts.ready.then(() => null))
  await nextFrames(page)
}

const SHOTS = [
  {
    name: "comments",
    as: "ana",
    url: `/drops/${state.billing.id}`,
    async prepare(page) {
      const frame = await docFrame(page)
      const cards = frame.locator("drop-comments .cr-card")
      await cards.nth(2).waitFor({ timeout: WAIT })
      await frame.evaluate(() => {
        const title = document.querySelector("h1")
        window.scrollTo(0, title.getBoundingClientRect().top + window.scrollY - 20)
      })
      await nextFrames(frame)
      await cards.first().click()
      await page.getByRole("dialog", { name: `Comment ${state.billing.comment}` }).waitFor({ timeout: WAIT })
    },
    async landmark(page) {
      const frame = await docFrame(page)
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
      return null
    },
  },
]

async function signIn(context, { email }) {
  const response = await context.request.post(new URL("/api/auth/sign-in/email", origin).href, {
    headers: { origin: origin.origin },
    data: { email, password: PASSWORD },
  })
  if (!response.ok()) fail(`Signing in as ${email} answered ${response.status()}. Seed this Drop first.`)
}

async function landmarks(page, shot, errors) {
  const missing = await shot.landmark(page)
  if (missing) return missing
  if (errors.length) return `the page threw: ${errors[0]}`
  const toasts = await page.locator("[data-sonner-toast], [role='alert']").count()
  return toasts ? `${toasts} toast or alert on the page` : null
}

const only = process.env.SHOTS?.split(",").map((name) => name.trim())
await Promise.all([mkdir(out, { recursive: true }), mkdir(failures, { recursive: true })])
const browser = await chromium.launch()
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
  })
  await signIn(context, state.people[shot.as])
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.clock.install({ time: state.at + 2 * 60_000 })
  try {
    await page.goto(new URL(shot.url, origin).href)
    await page.waitForFunction(
      () => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false,
      null,
      {
        timeout: WAIT,
      },
    )
    await shot.prepare(page)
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
