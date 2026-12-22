import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { runnerImport } from "vite-plus"

const root = fileURLToPath(new URL("..", import.meta.url))
const { module } = await runnerImport(`${root}lib/screen.ts`, { root, configFile: false, logLevel: "error" })
const read = (page, loading = false) =>
  page.evaluate(`(${module.readScreen})(${JSON.stringify(page.url())}, ${loading})`)
const browser = await chromium.launch({ channel: "chromium" })

const publicUrl = process.argv[2]
if (publicUrl) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 683 } })
  await page.goto(publicUrl, { waitUntil: "networkidle" })
  const started = Date.now()
  const screen = await read(page)
  const { html, css, assets, links } = screen
  console.log(`${Date.now() - started} ms, html ${html.length}, css ${css.join("").length} in ${css.length} sheets`)
  console.log(assets.join("\n"))
  console.log(`${links.length} links`, screen.root, screen.body)
  await browser.close()
  process.exit()
}

const font = readFileSync(
  createRequire(import.meta.url).resolve("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"),
)
const box = (color, size = 40) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="${color}"/></svg>`
const svg = "image/svg+xml"
const css = "text/css"
const files = {
  "/deep/css/main.css": [
    css,
    `@charset "utf-8"; @layer base, late;
    @import "../more.css" layer(late) supports(display: grid) screen and (min-width: 10px);
    @import url(/print.css) print;
    /* url(comment-secret.png) */
    @font-face { font-family: "Geist"; src: url(geist.eot); src: local("No Such Font"), url("/geist.woff") format("woff"), url(/geist.woff2) format("woff2"); font-weight: 100 900; font-display: swap; unicode-range: U+00-FF }
    @font-face { font-family: Geist; src: url(/cyrillic.woff2) format("woff2"); font-weight: 100 900; unicode-range: U+400-4ff }
    @font-face { font-family: Fallback; src: local(Arial); size-adjust: 90% }
    :root { color-scheme: light dark; --icon: url( "../icon a.svg" ) }
    body { font: 16px Geist, Fallback }
    .mask { width: 24px; height: 24px; background: red; -webkit-mask: var(--icon) center/contain; mask-image: url(../icon\\ a.svg) }
    .vendor::-moz-focus-inner { border: 0 }
    .set { background-image: image-set("../a.png" 1x, url(../b.png) type("image/png") 2x) }
    .inline { background: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>') }
    .text::before { content: "url(kept-as-text.png)" }
    .before\\:content-\\[\\'\\'\\]::before { content: "" } .after-escape { background: url(../after.png) }
    .clip { clip-path: url(#clip) }
    .hidden { display: none } .secret { display: none }
    @media (max-width: 600px) { input { display: block } }
    @media (min-width: 900px) { .lg\\:hidden { display: none } }
    @media (min-width: 2000px) { .xl\\:flex { display: flex } }
    @media (prefers-color-scheme: dark) and (min-width: 1px) { .scheme { color: rgb(1, 2, 3) } }
    @media not (prefers-color-scheme: light) { .scheme { background: rgb(4, 5, 6) } }
    [data-tone="warm"] { color: orange } [data-api] { color: teal } .label::after { content: attr(data-label) }
    :not(:defined) { opacity: .4 }
    x-real:defined { color: rgb(2, 2, 2) }
    @keyframes in { from { opacity: 0 } to { opacity: .5 } }
    .done { animation: in 1ms forwards }`,
  ],
  "/deep/more.css": [css, `.more { background: url(img/more.png) } @import "bogus.css";`],
  "/print.css": [css, "body { display: none }"],
  "/off.css": [css, ".off { color: red }"],
  "/sprite.svg": [
    svg,
    `<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop stop-color="blue"/></linearGradient></defs><symbol id="star" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10" fill="url(#g)"/></symbol><symbol id="unused"/></svg>`,
  ],
  "/deep/icon a.svg": [svg, box("black")],
  "/lazy.svg": [svg, box("lime")],
  "/big.svg": [svg, box("navy", 80)],
  "/geist.woff2": ["font/woff2", font],
}
const cdnFiles = {
  "/open.css": [css, ".cdn { background: url(img/cdn.png) }", { "access-control-allow-origin": "*" }],
  "/closed.css": [css, ".closed { color: red }"],
  "/taint.svg": [svg, box("purple")],
}
const pageHtml = (cdn) => `<!doctype html><html lang="en" data-theme="moss" data-token="html-secret">
<head><meta name="color-scheme" content="light dark"><link rel="stylesheet" href="/deep/css/main.css">
<link rel="stylesheet" href="/off.css" disabled><link rel="stylesheet" href="${cdn}/open.css" media="screen">
<link rel="stylesheet" href="${cdn}/closed.css"><style id="js"></style><style>.late { color: rgb(9, 9, 9) }</style></head>
<body class="layout" style="margin: 12px; background-image: url(body.png)">
<h1 hidden>hidden-secret</h1><script>window.x = "script-secret"</script><noscript>noscript-secret</noscript>
<template><p>template-secret</p></template><h1 id="title">Fixture</h1>
<x-card data-tone="warm" data-api="/api?token=attr-secret" data-label="shown" data-other="other-secret" onclick="alert(1)">card</x-card>
<div class="secret">hidden-secret</div><div class="hidden xl:flex"><a href="/wide">wide only</a></div><div class="lg:hidden">narrow only</div>
<p>a<span id="gap" style="visibility: hidden">hidden-secret</span>b</p>
<div style="visibility:hidden">hidden-secret<b style="visibility:visible">peek</b></div>
<dialog>hidden-secret</dialog><dialog id="modal">modal</dialog><div popover id="pop">popover</div>
<details><summary>more</summary>hidden-secret</details><details open><summary>less</summary>open text</details>
<i class="mask"></i><i class="set"></i><i class="more"></i><i class="cdn"></i><i class="scheme">scheme</i>
<svg style="display:none"><symbol id="used"><path d="M0 0h9v9z"/></symbol><symbol id="spare"><path d="M1 1"/></symbol></svg>
<svg id="art" width="50" height="50" viewBox="0 0 50 50"><metadata>metadata-secret</metadata><defs><clipPath id="clip"><circle r="9" pathLength="1"/></clipPath></defs>
<use href="#used"/><use xlink:href="/sprite.svg#star" width="10" height="10"/><image href="/lazy.svg" width="5" height="5"/>
<text x="1" y="9" stroke-dasharray="2">svg text</text><a href="javascript:alert(1)"><animate attributeName="href" to="javascript:alert(2)"/></a>
<foreignObject width="9" height="9"><div>foreign</div></foreignObject></svg>
<math><mfrac><mi>x</mi><mn>2</mn></mfrac></math>
<img id="lazy" loading="lazy" src="/lazy.svg" style="margin-top:9000px">
<img id="dense" srcset="/big.svg 2x"><img id="revoked">
<picture><source srcset="/big.svg" media="(min-width:1px)"><img id="picked" src="/lazy.svg"></picture>
<canvas id="canvas" width="20" height="10"></canvas><canvas id="tainted" width="9" height="9"></canvas>
<video poster="/lazy.svg" src="/movie.mp4" width="60"></video><iframe src="/frame" width="70" height="30"></iframe>
<object data="/lazy.svg" type="image/svg+xml"></object><table background="/cells.png"><tr><td>cell</td></tr></table>
<form action="/submit"><input id="name" value="old"><input type="password" value="password-secret"><input autocomplete="cc-number" value="card-secret">
<select id="expiry" autocomplete="cc-exp-month"><optgroup><option>01<option selected>02</optgroup></select>
<input type="checkbox" id="check"><input type="checkbox" id="some"><input type="radio" checked><input placeholder="hint">
<input type="hidden" value="hidden-secret"><textarea id="area">
old</textarea><select id="pick"><option>one<option>two</select><progress value="3" max="9"></progress>
<button formaction="/x?private-id">Go</button></form>
<a href="/members?team=private-id">Members</a><a href="/logout">Sign out</a><a href="https://elsewhere.example.org/?private-id">Away</a>
<button data-href="/detail">Details</button><a href="/file" download>File</a>
<div id="scroller" style="height:20px;overflow:auto"><div style="height:200px"></div></div>
<p id="waapi">moved</p><p class="done">done</p><pre>

two lines</pre><div id="open"><b slot="s">slotted</b><i>unslotted-secret</i></div><div id="closed"></div><x-real></x-real>
<drop-review>drop-review-secret</drop-review>
<script>
document.getElementById("js").sheet.insertRule(".js { color: rgb(7, 7, 7) }")
const sheet = new CSSStyleSheet(); sheet.replaceSync(".adopted { background: url(adopted.png) }"); document.adoptedStyleSheets = [sheet]
const get = (id) => document.getElementById(id)
get("modal").showModal(); get("pop").showPopover()
get("name").value = "typed"; get("area").value = "\\ntyped text"; get("check").checked = true; get("some").indeterminate = true; get("pick").value = "two"
const paint = get("canvas").getContext("2d"); paint.fillStyle = "red"; paint.fillRect(0, 0, 20, 10)
const other = new Image(); other.onload = () => get("tainted").getContext("2d").drawImage(other, 0, 0); other.src = "${cdn}/taint.svg"
const blob = URL.createObjectURL(new Blob([${JSON.stringify(box("teal"))}], { type: "image/svg+xml" }))
get("revoked").onload = () => URL.revokeObjectURL(blob); get("revoked").src = blob
get("scroller").scrollTop = 33
get("waapi").animate({ transform: ["none", "translateX(50px)"] }, { duration: 1, fill: "forwards" })
get("open").attachShadow({ mode: "open" }).innerHTML = '<style>:host { color: rgb(8, 8, 8) } p { background: url(shadow.png) }</style><p><slot name="s">fallback-secret</slot></p>'
const closed = get("closed").attachShadow({ mode: "closed" }); closed.innerHTML = "<p class=adopted>closed root</p>"; closed.adoptedStyleSheets = [sheet]
customElements.define("x-real", class extends HTMLElement {})
</script></body></html>`

const serve = async (respond) => {
  const server = createServer((req, res) => {
    const [type, body, headers] = respond(decodeURI(req.url)) ?? []
    res.writeHead(type ? 200 : 404, { "content-type": type ?? "text/plain", ...headers }).end(body)
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { server, port: server.address().port }
}
const cdn = await serve((path) => cdnFiles[path])
const cdnOrigin = `http://127.0.0.1:${cdn.port}`
const many = `<!doctype html><style>${Array.from({ length: 3000 }, (_, i) => `.c${i}{color:red}`).join("")}</style><body>${'<div class="a"><p><b style="color:red">x</b></p><span hidden>y</span></div>'.repeat(1500)}`
const app = await serve((path) =>
  path === "/"
    ? ["text/html", pageHtml(cdnOrigin)]
    : path === "/many"
      ? ["text/html", many]
      : path === "/busy"
        ? ["text/html", '<body aria-busy="true">wait</body>']
        : files[path],
)
const origin = `http://localhost:${app.port}`
files["/icons"] = ["text/html", '<body><svg><use href="/sprite.svg#star"/></svg>']
const place = (el) => [...el.parentElement.children].indexOf(el)
const width = (el) => Math.round(el.getBoundingClientRect().width)
const checks = []
const check = (name, test) => checks.push([name, test])

try {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1000, height: 700 } })
  await context.addInitScript(() => {
    const closed = new WeakMap()
    const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
    Element.prototype.attachShadow = function (init) {
      const shadow = attach.call(this, init)
      closed.set(this, shadow)
      return shadow
    }
    ;(globalThis.chrome ??= {}).dom = { openOrClosedShadowRoot: (el) => closed.get(el) ?? el.shadowRoot }
  })
  const page = await context.newPage()
  await page.goto(`${origin}/`)
  await page.waitForTimeout(300)
  const screen = await read(page)
  const styles = screen.css.join("\n")
  const everything = JSON.stringify({ ...screen, links: [] })
  const asset = (path) => `drop-asset:${encodeURIComponent(origin + path)}`
  const listed = (path) => screen.assets.includes(origin + path)

  const copy = await browser.newPage({ colorScheme: "light", viewport: { width: 1000, height: 700 } })
  copy.on("dialog", () => assert.fail("a script ran"))
  await copy.setContent(
    `<!doctype html><head>${screen.css.map((text) => `<style>${text}</style>`).join("")}</head><body><template id="screen">${screen.html}</template></body>`,
  )
  await copy.evaluate(({ root: html, body }) => {
    for (const [name, value] of Object.entries(html)) document.documentElement.setAttribute(name, value)
    for (const [name, value] of Object.entries(body)) document.body.setAttribute(name, value)
    const template = document.querySelector("#screen")
    template.remove()
    document.body.replaceChildren(template.content.cloneNode(true))
  }, screen)
  const $ = (selector, fn) => copy.locator(selector).first().evaluate(fn)

  check("1 every tag, namespace and nesting stays", async () => {
    assert.equal(await $("#art clipPath circle", (el) => el.getAttribute("pathLength")), "1")
    assert.equal(
      await $("#art foreignObject div", (el) => el.namespaceURI + el.textContent),
      "http://www.w3.org/1999/xhtmlforeign",
    )
    assert.equal(await $("math mfrac mn", (el) => el.textContent), "2")
    assert.equal(await $("iframe", (el) => el.offsetWidth), 74)
    assert.equal(await $("object, body > img + iframe, img[style*='width']", (el) => el.localName), "img")
    assert.equal(await $("#title", place), await page.locator("#title").evaluate(place))
  })
  check("2 attributes the CSS uses stay, private ones don't", async () => {
    assert.match(screen.html, /<x-card data-tone="warm" data-api="" data-label="shown" data-undefined="">card/)
    assert.match(screen.html, /stroke-dasharray="2"/)
    assert.deepEqual(Object.keys(screen.root).sort(), ["data-theme", "lang", "style"])
    assert.doesNotMatch(screen.html, /\son\w+=|action=|javascript:|srcset|elsewhere|https?:\/\/(?!www\.w3)/)
  })
  check("3 hidden elements are shells, sprites and responsive parts keep their content", async () => {
    assert.doesNotMatch(everything, /-secret|private-id/)
    assert.match(screen.html, /<div class="secret"><\/div>/)
    assert.match(screen.html, /wide only<\/a>/)
    assert.match(screen.html, /narrow only/)
    assert.match(screen.html, /<symbol id="used"><path d="M0 0h9v9z"/)
    assert.doesNotMatch(screen.html, /M1 1/)
    assert.match(screen.html, /peek/)
    assert.equal(await $("#gap", width), await page.locator("#gap").evaluate(width))
  })
  check("4 images, lazy, dense, picture, poster and external sprites", async () => {
    assert.match(screen.html, new RegExp(`id="lazy" [^>]*src="${asset("/lazy.svg")}"`))
    assert.match(screen.html, new RegExp(`id="dense" src="${asset("/big.svg")}" width="40"`))
    assert.match(screen.html, new RegExp(`<source><img id="picked" src="${asset("/big.svg")}"`))
    assert.match(screen.html, /id="revoked" src="drop-asset:blob%3A/)
    assert.match(screen.html, new RegExp(`<video width="60" poster="${asset("/lazy.svg")}"`))
    assert.match(screen.html, new RegExp(`<table background="${asset("/cells.png")}"`))
    assert.match(screen.html, new RegExp(`<image width="5" height="5" href="${asset("/lazy.svg")}"`))
    assert.equal(await $("#art use:nth-of-type(2)", (el) => el.getBBox().width), 10)
    assert.match(screen.html, /fill="url\(&quot;#drop-sprite-0-g&quot;\)"|fill="url\(#drop-sprite-0-g\)"/)
    assert.ok(await $("#art > defs:last-child > [id$=-g]", (el) => el.localName === "linearGradient"))
    assert.doesNotMatch(screen.html, /unused/)
  })
  check("5 author CSS, imports, media, disabled, adopted, urls", async () => {
    assert.match(styles, /::-moz-focus-inner/)
    assert.match(styles, /@media screen and \(min-width: 10px\)\{@supports \(display: grid\)\{@layer late\{/)
    assert.match(styles, /@media print\{body/)
    assert.doesNotMatch(styles, /\.off|comment-secret|bogus|@charset/)
    for (const path of [
      "/deep/icon a.svg",
      "/deep/a.png",
      "/deep/b.png",
      "/deep/after.png",
      "/deep/img/more.png",
      "/adopted.png",
    ])
      assert.ok(listed(encodeURI(path)), path)
    assert.ok(screen.assets.includes(`${cdnOrigin}/img/cdn.png`))
    assert.match(styles, /@media screen\{\.cdn/)
    assert.ok(screen.css.includes(`@import url("drop-asset:${encodeURIComponent(`${cdnOrigin}/closed.css`)}");`))
    assert.ok(screen.assets.includes(`${cdnOrigin}/closed.css`))
    assert.match(styles, /\.js \{ color: rgb\(7, 7, 7\)/)
    assert.match(styles, /url\('data:image\/svg\+xml,<svg xmlns=/)
    assert.match(styles, /content: "url\(kept-as-text\.png\)"/)
    assert.match(styles, /url\("#clip"\)/)
    assert.match(screen.body.style, new RegExp(asset("/body.png")))
  })
  check("6 only the fonts the page loaded, one format each", async () => {
    assert.ok(listed("/geist.woff2"))
    assert.ok(!screen.assets.some((url) => /cyrillic|\.eot|\.woff$/.test(url)))
    assert.equal(styles.match(/@font-face/g).length, 2)
    assert.match(styles, /font-family: Fallback;size-adjust: 90%;src: local\(Arial\)/)
  })
  check("7 form state, dialogs, popovers and details", async () => {
    assert.equal(await $("#name", (el) => el.value), "typed")
    assert.equal(await $("#area", (el) => el.value), "\ntyped text")
    assert.equal(await $("#pick", (el) => el.value), "two")
    assert.equal(await $("#expiry", (el) => el.querySelector("[selected]") !== null), false)
    assert.equal(await $("#check", (el) => el.checked && el.inert), true)
    assert.match(screen.html, /id="some"[^>]* data-indeterminate=""/)
    assert.match(screen.html, /placeholder="hint"/)
    assert.match(screen.html, /<progress max="9" value="3"/)
    assert.match(screen.html, /<dialog id="modal" data-modal="">modal/)
    assert.match(screen.html, /popover="manual" id="pop" data-popover-open="">popover/)
    assert.match(screen.html, /<details><summary>more<\/summary><\/details>/)
    assert.match(screen.html, /open text/)
    assert.equal(await $("pre", (el) => el.textContent), "\ntwo lines")
  })
  check("8 held script animations and finished CSS ones", async () => {
    assert.equal(await $("#waapi", (el) => getComputedStyle(el).transform), "matrix(1, 0, 0, 1, 50, 0)")
    assert.equal(await $(".done", (el) => `${getComputedStyle(el).opacity} ${el.getAnimations().length}`), "0.5 0")
  })
  check("9 the captured color scheme stays", async () => {
    assert.equal(await $(".scheme", (el) => getComputedStyle(el).color), "rgb(1, 2, 3)")
    assert.equal(await $(".scheme", (el) => getComputedStyle(el).backgroundColor), "rgb(4, 5, 6)")
    assert.equal(await $("html", (el) => getComputedStyle(el).colorScheme), "dark")
  })
  check("10 open and closed shadow roots", async () => {
    assert.equal(await $("#open", (el) => getComputedStyle(el).color), "rgb(8, 8, 8)")
    assert.equal(await $("#open", (el) => el.shadowRoot.querySelector("slot").assignedNodes().length), 1)
    assert.equal(await $("#closed", (el) => el.shadowRoot.querySelector("p").textContent), "closed root")
    assert.match(screen.html, /<style>\.adopted \{ background: url\("drop-asset:/)
    assert.ok(listed("/shadow.png"))
    assert.equal(await $("x-real", (el) => getComputedStyle(el).color + getComputedStyle(el).opacity), "rgb(2, 2, 2)1")
    assert.equal(await $("x-card", (el) => getComputedStyle(el).opacity), "0.4")
  })
  check("11 scroll and canvas", async () => {
    assert.match(screen.html, /id="scroller"[^>]* data-scroll="0,33"/)
    assert.match(screen.html, /id="canvas"[^>]* data-draw="data:image\/png/)
    assert.match(screen.html, /<canvas id="tainted" width="9" height="9"><\/canvas>/)
  })
  check("links, title and refusals", async () => {
    assert.deepEqual(screen.links, [`${origin}/members?team=private-id`, `${origin}/detail`])
    assert.match(screen.html, /<a href="#" data-link="0">Members/)
    assert.equal(screen.title, "Fixture")
    assert.ok(!everything.includes("drop-review"))
    assert.equal(await page.evaluate(`(${module.readScreen})("${origin}/else")`), null)
    await page.goto(`${origin}/busy`)
    assert.equal(await read(page, true), null)
  })
  check("a sprite that fails once is read again, and one that keeps failing is reported", async () => {
    let failures = 1
    await page.goto(`${origin}/icons`)
    await page.route("**/sprite.svg", (route) => (failures-- > 0 ? route.abort() : route.continue()))
    const again = await read(page)
    assert.match(again.html, /<symbol id="drop-sprite-0-star"/)
    assert.deepEqual(again.unread, [])
    failures = Infinity
    assert.deepEqual((await read(page)).unread, [`${origin}/sprite.svg`])
    await page.unroute("**/sprite.svg")
  })
  check("6,000 elements and 3,000 rules in under 2 s", async () => {
    await page.goto(`${origin}/many`)
    const started = Date.now()
    await read(page)
    const took = Date.now() - started
    console.log(`     ${took} ms`)
    assert.ok(took < 2000)
  })

  for (const [name, test] of checks) {
    try {
      await test()
      console.log(`ok   ${name}`)
    } catch (error) {
      process.exitCode = 1
      console.log(`FAIL ${name}\n${error.message.slice(0, 900)}`)
    }
  }
  if (process.exitCode && process.env.DEBUG) console.log(screen.html, screen.css, screen.assets)
} finally {
  await browser.close()
  app.server.close()
  cdn.server.close()
}
