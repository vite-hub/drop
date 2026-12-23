import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { runnerImport } from "vite-plus"
import { startChromium, startFirefox } from "./fidelity/browsers.mjs"
import { EMAIL, startFakeDrop } from "./fidelity/fake-drop.mjs"
import { compare, crop, save, stitch } from "./fidelity/pixels.mjs"
import { PAGES, startSite } from "./fidelity/site.mjs"

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    depth: { type: "string", default: "0" },
    self: { type: "boolean", default: false },
    pages: { type: "string" },
    extension: { type: "string" },
    threshold: { type: "string", default: "0.1" },
    widths: { type: "string" },
    out: { type: "string" },
  },
})
const name = positionals[0] === "firefox" ? "firefox" : "chrome"
const local = (path) => fileURLToPath(new URL(path, import.meta.url))
const extension = options.extension ?? local(`../.output-e2e/${name}-mv3`)
const out = options.out ?? local(`../.cache/fidelity-${options.url ? new URL(options.url).hostname : name}`)
const threshold = Number(options.threshold)
const root = local("../../..")
const { module: runtime } = await runnerImport(local("./fidelity/runtime.mjs"), {
  root,
  configFile: false,
  logLevel: "error",
})
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const site = options.url ? undefined : await startSite()
const drop = await startFakeDrop()
const browser = await (name === "firefox" ? startFirefox : startChromium)(extension)
const rows = []
const faults = []
const fault = (where, what) => {
  faults.push(`${where}: ${what}`)
  console.log(`  !! ${where}: ${what}`)
}

async function read(scroll) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- this runs in the page
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  if (scroll) {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
      scrollTo({ top: y, behavior: "instant" })
      await wait(80)
    }
    scrollTo({ top: 0, behavior: "instant" })
  }
  const images = [...document.images].map(
    (image) =>
      image.complete || new Promise((done) => ["load", "error"].forEach((type) => image.addEventListener(type, done))),
  )
  await Promise.race([Promise.all([document.fonts.ready, ...images]), wait(5000)])
  await wait(500)
}

async function still() {
  for (const animation of document.getAnimations()) {
    if (animation.playState !== "running" || animation.timeline !== document.timeline) continue
    if (animation.effect.getComputedTiming().endTime === Infinity) {
      animation.pause()
      animation.currentTime = 0
    } else animation.finish()
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
}

function inspect() {
  const boxes = {}
  for (const el of document.querySelectorAll('[id^="c-"]')) {
    const { x, y, width, height } = el.getBoundingClientRect()
    boxes[el.id] = [x + scrollX, y + scrollY, width, height].map(Math.round)
  }
  const left = [...document.querySelectorAll("*")].filter(
    (el) =>
      !el.matches("script, style, template, link") &&
      [...el.attributes].some(({ value }) => value.includes("drop-asset:") && !value.startsWith("{")),
  )
  const sheets = [...document.styleSheets].filter((sheet) => {
    try {
      return [...sheet.cssRules].some((rule) => rule.cssText.includes("drop-asset:"))
    } catch {
      return false
    }
  })
  const broken = [...document.images].filter((image) => image.complete && !image.naturalWidth)
  const pointer = document.querySelector("#c-cursor .pic")
  return {
    boxes,
    height: document.documentElement.scrollHeight,
    broken: broken.map((image) => image.closest('[id^="c-"]')?.id ?? image.outerHTML.slice(0, 80)),
    fonts: [...document.fonts]
      .filter(({ status }) => status === "loaded")
      .map(({ family, weight }) => `${family.replaceAll(/["']/g, "")} ${weight}`),
    tokens: left.length + sheets.length,
    cursor: pointer && getComputedStyle(pointer).cursor,
    problems: globalThis.__fidelity ?? [],
    requests: performance.getEntriesByType("resource").map((entry) => entry.name),
  }
}

async function look(tab, { scroll = true, view = false, fades = false } = {}) {
  await browser.run(tab, read, scroll)
  await browser.run(tab, still)
  const info = await browser.run(tab, inspect)
  if (view) return { ...info, boxes: {}, image: await stitch([{ png: await browser.shot(tab), y: 0 }]) }
  const shots = []
  let y = -1
  for (let next = 0; ; next += 768) {
    const at = await browser.run(
      tab,
      async (top) => {
        scrollTo({ top, behavior: "instant" })
        await new Promise((resolve) => setTimeout(resolve, 120))
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return Math.round(scrollY)
      },
      next,
    )
    if (at === y) break
    await browser.run(tab, still)
    let png = await browser.shot(tab)
    for (let same = !fades; !same;) {
      await new Promise((resolve) => setTimeout(resolve, 600))
      const later = await browser.shot(tab)
      same = Buffer.compare(png, later) === 0
      png = later
    }
    shots.push({ png, y: (y = at) })
  }
  return { ...info, image: await stitch(shots, y + 768) }
}

const prepare = { "/scrolled": () => scrollTo({ top: 700, behavior: "instant" }) }
const lookOptions = (path) => (prepare[path] ? { scroll: false, view: true } : { fades: path === "/scenes" })

async function original(url, path, view) {
  const tab = await browser.open(url, view)
  if (prepare[path]) await browser.run(tab, prepare[path])
  const seen = await look(tab, lookOptions(path))
  await browser.close(tab)
  return seen
}

const label = (where) => `${where.capture} ${where.path}${where.width === 1366 ? "" : ` @${where.width}`}`
const bands = (height) =>
  Object.fromEntries(
    Array.from({ length: Math.ceil(height / 768) }, (_, index) => [
      `screen ${index + 1}`,
      [0, index * 768, 1e5, Math.min(768, height - index * 768)],
    ]),
  )

const cut = (image, [x, y, width, height]) => crop(image, { x, y, width, height })
const lost = (list, others) => [...new Set(list.filter((item) => !others.includes(item)))]

async function judge(where, before, after) {
  const boxes = options.url ? bands(before.height) : before.boxes
  const afterBoxes = options.url ? bands(after.height) : after.boxes
  const folder = join(
    out,
    where.capture,
    `${where.path.replaceAll(/[^\w-]+/g, "_").replace(/^_$/, "_start")}-${where.width}`,
  )
  const pairs = [["page", before.image, after.image]]
  for (const [id, box] of Object.entries(boxes)) {
    pairs.push([
      id,
      cut(before.image, box),
      afterBoxes[id] ? cut(after.image, afterBoxes[id]) : { width: 0, height: 0 },
    ])
  }
  for (const [block, a, b] of pairs) {
    const { percent, diff } = compare(a, b)
    const missing = !b.width
    rows.push({ ...where, block, percent: missing ? 100 : percent, missing })
    if (block !== "page" && percent <= threshold) continue
    await save(join(folder, `${block}.original.png`), a)
    await save(join(folder, `${block}.copy.png`), b)
    await save(join(folder, `${block}.diff.png`), diff)
  }
  if (before.cursor) {
    const kept = /url\("(data|blob):/.test(after.cursor ?? "") || after.cursor === before.cursor
    rows.push({ ...where, block: "c-cursor (value)", percent: kept ? 0 : 100 })
  }
  for (const image of lost(after.broken, before.broken)) fault(label(where), `broken image in ${image}`)
  for (const font of lost(before.fonts, after.fonts)) fault(label(where), `font not loaded: ${font}`)
  if (after.tokens) fault(label(where), `${after.tokens} unresolved asset references`)
}

const send = async (type, payload) => {
  const reply = await browser.ext(
    async (message) => {
      if (message.type === "capture.add") await chrome.tabs.update(message.tabId, { active: true })
      return chrome.runtime.sendMessage(message)
    },
    { ...payload, type },
  )
  if (!reply?.ok) throw new Error(`${type}: ${reply?.error}`)
  return reply.value.capture
}

async function capture({ pages, depth = 0, dark }, origin) {
  const tab = await browser.open(origin + pages[0], { dark })
  const tabId = await browser.ext(
    async (url) => (await chrome.tabs.query({})).find((item) => item.url === url)?.id,
    await browser.run(tab, () => location.href),
  )
  for (const path of depth ? pages.slice(0, 1) : pages) {
    if (path !== pages[0]) await browser.goto(tab, origin + path)
    await browser.front(tab)
    await browser.run(tab, read, false)
    if (prepare[path]) await browser.run(tab, prepare[path])
    await send("capture.add", { tabId, origin, drop: drop.url, depth })
  }
  let state = await send("state.get", { tabId })
  while (state.running) {
    await sleep(300)
    state = await send("state.get", { tabId })
  }
  if (state.error) fault(pages[0], state.error)
  for (const { origin: from, count } of state.missing ?? []) fault(pages[0], `${count} files from ${from} are missing`)
  const urls = await browser.ext(async () => {
    const find = (value) =>
      value && typeof value === "object"
        ? (Array.isArray(value.screens) && value.screens.some((screen) => screen.url) && value.screens) ||
          Object.values(value).map(find).find(Boolean)
        : undefined
    return find(await chrome.storage.session.get(null)).map((screen) => screen.url)
  })
  await send("capture.save", { tabId, count: state.titles.length })
  await browser.ext(async (keep) => {
    const done = (await chrome.tabs.query({})).filter((item) => item.url === `${keep}/d/copy`)
    await chrome.tabs.remove(done.map((item) => item.id))
  }, drop.url)
  await browser.close(tab)
  return { html: drop.uploads.at(-1), urls }
}

const RECORDER = `<script>globalThis.__fidelity=[];addEventListener("securitypolicyviolation",(e)=>__fidelity.push("CSP "+e.violatedDirective+" "+e.blockedURI.slice(0,120)),true);addEventListener("error",(e)=>e.target.type==="image"||__fidelity.push("error "+(e.message||"loading "+e.target.tagName+" "+(e.target.src||e.target.href||"")).slice(0,160)),true);addEventListener("unhandledrejection",(e)=>__fidelity.push("rejection "+e.reason))</script>`

async function openCopy(html) {
  const tab = await browser.open(`${drop.url}/view`)
  tab.requests.length = 0
  await browser.run(
    tab,
    (srcdoc) =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe")
        frame.setAttribute("sandbox", "allow-scripts")
        frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0"
        frame.addEventListener("load", () => resolve())
        frame.srcdoc = srcdoc
        document.body.append(frame)
      }),
    runtime.injectRuntime(html, false, 0, true).replace(/<head[^>]*>/i, (head) => head + RECORDER),
  )
  tab.framed = true
  while (!(await browser.run(tab, () => location.href === "about:srcdoc" && innerWidth > 0))) await sleep(50)
  return tab
}

function show(index) {
  const inside = (node) =>
    node.querySelector("[data-screen-picker]") ??
    [...node.querySelectorAll("*")].map((el) => el.shadowRoot && inside(el.shadowRoot)).find(Boolean)
  const picker = inside(document)
  if (!picker) return index === 0
  picker.style.setProperty("display", "none", "important")
  if (picker.selectedIndex === index) return true
  picker.selectedIndex = index
  picker.dispatchEvent(new Event("change", { bubbles: true }))
  return picker.selectedIndex === index
}

async function checkFile(copy, html) {
  writeFileSync(join(out, `${copy}.html`), html)
  console.log(`  ${copy}: ${(html.length / 1024).toFixed(0)} KiB`)
  if (!site) return
  const embedded = [...html.matchAll(/data:(?:text|image\/svg)[^;,"]*;base64,([\w+/=]+)/g)].map((match) =>
    atob(match[1]),
  )
  const text = [
    html,
    html.replaceAll(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
    ...embedded,
  ].join("\n")
  for (const secret of [...site.secrets, "S3CRET-drop"])
    if (text.includes(secret)) fault(copy, `the file holds ${secret}`)
}

const originals = new Map()
async function originalOnce(url, path, width, dark) {
  const key = `${path} ${width}`
  if (!originals.has(key)) originals.set(key, await original(url, path, { width, dark }))
  return originals.get(key)
}

async function run({ name: captureName, widths = () => [1366], ...plan }, origin) {
  console.log(captureName)
  const saved = await capture(plan, origin)
  await checkFile(captureName, saved.html)
  const found = saved.urls.map((url) => new URL(url))
  for (const path of site ? plan.pages : [])
    if (!found.some((url) => url.pathname === path)) fault(captureName, `${path} was not captured`)
  const looks = found.flatMap((url, index) => widths(url.pathname).map((width) => ({ url, index, width })))
  for (const { url, width } of looks) await originalOnce(url.href, url.pathname, width, plan.dark)
  const hits = site?.hits.length
  const tab = await openCopy(saved.html)
  for (const { url, index, width } of looks) {
    const where = { capture: captureName, path: url.pathname, width }
    await browser.size(tab, width, 768)
    if (!(await browser.run(tab, show, index))) {
      fault(label(where), "the screen picker did not switch")
      continue
    }
    await judge(where, originals.get(`${url.pathname} ${width}`), await look(tab, lookOptions(url.pathname)))
  }
  const { problems, requests } = await browser.run(tab, inspect)
  const some = (what, list) => {
    const all = [...new Set(list)]
    if (all.length) fault(captureName, `${all.length} ${what}, such as ${all[0].slice(0, 200)}`)
  }
  some("errors in the copy", [...problems, ...tab.errors])
  some(
    "requests from the copy",
    [...tab.requests, ...requests].filter((url) => /^(https?|wss?):/.test(url)),
  )
  if (site && site.hits.length > hits)
    fault(captureName, `the copy reached the site: ${site.hits.slice(hits).join(", ")}`)
  await browser.close(tab)
}

async function self() {
  const all = [...PAGES, "/dark", "/theme", "/theme-partial", "/scrolled"]
  for (const path of options.pages?.split(",") ?? all) {
    const dark = path === "/dark"
    const first = await original(site.app + path, path, { dark })
    await judge({ capture: "twice", path, width: 1366 }, first, await original(site.app + path, path, { dark }))
    if (!["/", "/state", "/layout", "/motion", "/popover", "/reveal"].includes(path)) continue
    const tab = await browser.open(site.app + path)
    const html = await browser.run(tab, async () => (await fetch(location.href)).text())
    await browser.close(tab)
    const framed = await openCopy(html)
    await judge({ capture: "framed", path, width: 1366 }, first, await look(framed))
    await browser.close(framed)
  }
}

const cell = (text = "") => text.padStart(12)

function report() {
  const captures = [...new Set(rows.map((row) => row.capture))]
  const table = new Map()
  for (const row of rows) {
    const key = `${row.path}${row.width === 1366 ? "" : ` @${row.width}`} ${row.block}`
    table.set(key, { ...table.get(key), [row.capture]: row.missing ? "missing" : row.percent.toFixed(2) })
  }
  const lines = [`${"".padEnd(44)}${captures.map((item) => cell(item)).join("")}`]
  for (const [key, cells] of table) lines.push(`${key.padEnd(44)}${captures.map((item) => cell(cells[item])).join("")}`)
  const failing = (line) => line.split(/\s+/).some((item) => item === "missing" || Number(item) > threshold)
  writeFileSync(join(out, "report.txt"), `${lines.join("\n")}\n\n${faults.join("\n")}\n`)
  writeFileSync(
    join(out, "report.json"),
    JSON.stringify({ browser: browser.version, extension, rows, faults }, null, 2),
  )
  const red = rows.filter((row) => row.percent > threshold)
  console.log(`\n${browser.version}, % of pixels that differ, only rows over ${threshold} %`)
  console.log([lines[0], ...lines.slice(1).filter((line) => failing(line.slice(44)))].join("\n"))
  console.log(
    `\n${rows.length - red.length} of ${rows.length} within ${threshold} %, ${faults.length} other faults. ${out}`,
  )
  process.exitCode = red.length || faults.length ? 1 : 0
}

const bothWidths = (path) => (path === "/responsive" ? [1366, 390] : [1366])

try {
  if (site) await browser.close(await browser.open(`${site.app}/login`))
  await browser.close(await browser.open(drop.url))
  await browser.ext(
    ([address, email]) =>
      chrome.storage.local.set({
        drop: address,
        links: { [address]: { drop: address, email, id: "fidelity", clientId: "test", refreshToken: "unused" } },
      }),
    [drop.url, EMAIL],
  )
  if (options.self) await self()
  else if (options.url) {
    const { origin, pathname, search } = new URL(options.url)
    const widths = () => (options.widths ?? "1366").split(",").map(Number)
    await run({ name: "copy", pages: [pathname + search], depth: Number(options.depth), widths }, origin)
    for (const [key, first] of originals) {
      const [path, width] = key.split(" ")
      const again = await original(origin + path, path, { width: Number(width) })
      await judge({ capture: "live twice", path, width: Number(width) }, first, again)
    }
  } else {
    const wanted = options.pages?.split(",")
    const plans = [
      { name: "opened", pages: PAGES, widths: bothWidths },
      { name: "crawled", pages: PAGES, depth: 1, widths: bothWidths },
      { name: "dark", pages: ["/dark"], dark: true },
      { name: "theme", pages: ["/theme"] },
      { name: "partial", pages: ["/theme-partial"] },
      { name: "scrolled", pages: ["/scrolled"] },
    ]
    for (const plan of plans) {
      const pages = plan.depth ? plan.pages : plan.pages.filter((path) => !wanted || wanted.includes(path))
      if (!pages.length) continue
      await run({ ...plan, pages }, site.app).catch((error) => fault(plan.name, error.message.split("\n")[0]))
    }
    if (site.visibility.length) console.log(`\n/reveal ran as: ${site.visibility.join(", ")}`)
  }
  report()
} finally {
  await browser.quit()
  drop.close()
  site?.close()
}
