import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"
import { test } from "vite-plus/test"
import { injectRuntime } from "../../shared/plan-runtime.ts"
import { appLinkIssues, buildProjectDocument } from "../../shared/project-bundle.ts"

/**
 * What `vite build` writes for an app with lazy routes, minified: no space after `import` or `from`, a template
 * literal for the lazy chunk, a chunk that imports the entry back, and the preload helper that resolves a chunk's CSS
 * against `import.meta`. The page has its own import map, as a Nuxt 5 build does.
 */
const files = {
  "index.html":
    '<!doctype html><html><head><script type="importmap">{"imports":{"greeting":"data:text/javascript,export default \'hi\'"}}</script><script type="module" crossorigin src="./assets/index-1.js"></script></head><body><div id="app">loading</div></body></html>',
  "assets/index-1.js": [
    'import"./side-1.js";import{n as e}from"./shared-1.js";import g from"greeting";',
    'window.own=[g,new URL("/assets/logo-1.png",import.meta.url).href,import.meta.resolve("./logo-1.png"),import.meta.resolve("greeting")];',
    "window.runs=(window.runs||0)+1;",
    "var t=()=>`entry ${e}`;",
    'document.querySelector("#app").textContent=t();',
    "import(`./lazy-1.js`).then(m=>{document.querySelector('#app').textContent=m.default()});",
    "(async()=>{const href=new URL(import.meta.resolve(new URL(`./sheet-1.css`,import.meta.url).href));",
    "window.sheet=href.pathname.endsWith('.css');",
    'const l=document.createElement("link");l.rel="stylesheet";l.href=href.href;',
    "await new Promise(r=>{l.onload=r;l.onerror=r;document.head.append(l)})})();",
    "export{t};",
  ].join(""),
  "assets/lazy-1.js":
    'import{t as e}from"./index-1.js";import{n}from"./shared-1.js";var r=()=>`lazy of ${e()}, ${n}, runs ${window.runs}`;export{r as default};',
  "assets/shared-1.js": "var n=`shared`;export{n};",
  "assets/side-1.js": "window.side=(window.side||0)+1;",
  "assets/sheet-1.css": "body{color:rgb(1,2,3)}",
}

// Firefox reads only a page's first import map, so the app's own map and the bundled files have to share one.
test.each([
  ["Chromium", chromium],
  ["Firefox", firefox],
])(
  "a lazy chunk, an import without a space, a chunk that imports the entry back and its CSS all load in %s",
  async (_name, engine) => {
    const document = injectRuntime(buildProjectDocument(files, "index.html"), false, 0, true)
    const browser = await engine.launch()
    try {
      const page = await browser.newPage()
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))
      await page.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "drop.test"
          ? route.fulfill({ contentType: "text/html", body: document })
          : route.abort(),
      )
      await page.goto("https://drop.test/")
      await page.waitForFunction(() => document.querySelector("#app").textContent.startsWith("lazy"))
      assert.equal(await page.textContent("#app"), "lazy of entry shared, shared, runs 1")
      assert.deepEqual(await page.evaluate(() => [window.runs, window.side, window.sheet]), [1, 1, true])
      await page.waitForFunction(() => getComputedStyle(document.body).color === "rgb(1, 2, 3)")
      // A file outside the bundle, such as an image or a worker, keeps its address on the app's origin.
      const logo = "https://drop.test/assets/logo-1.png"
      assert.deepEqual(await page.evaluate(() => window.own), [
        "hi",
        logo,
        logo,
        "data:text/javascript,export default 'hi'",
      ])
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
  60_000,
)

test("bundled stylesheets apply only when their media queries match", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 } })
    const html = buildProjectDocument(
      {
        "index.html": `<!doctype html>
          <link rel="stylesheet" href="wide.css" media="(width > 800px)">
          <link rel="stylesheet " href="print.css" media=print>
          <main>Report</main>`,
        "wide.css": "main { display: grid }",
        "print.css": "main { display: none }",
      },
      "index.html",
    )
    assert.ok(html.includes('<style data-file="print.css" media="print">'))
    await page.setContent(html)
    const display = () => page.locator("main").evaluate((el) => getComputedStyle(el).display)
    assert.equal(await display(), "block")
    await page.setViewportSize({ width: 960, height: 480 })
    assert.equal(await display(), "grid")
    await page.emulateMedia({ media: "print" })
    assert.equal(await display(), "none")
  } finally {
    await browser.close()
  }
}, 60_000)

test("a chunk missing from the app warns, whichever way minified code imports it", () => {
  const paths = ["index.html", "assets/index-1.js"]
  const sent = {
    "index.html": files["index.html"],
    "assets/index-1.js":
      'import"./gone-1.js";import(`./gone-2.js`);import("./gone-3.js");import{a}from"./gone-4.js";import(`./${name}.js`)',
  }
  assert.deepEqual(appLinkIssues(sent, paths), [
    'assets/index-1.js loads a module "./gone-1.js", but assets/gone-1.js isn\'t in the app.',
    'assets/index-1.js loads a module "./gone-2.js", but assets/gone-2.js isn\'t in the app.',
    'assets/index-1.js loads a module "./gone-3.js", but assets/gone-3.js isn\'t in the app.',
    'assets/index-1.js loads a module "./gone-4.js", but assets/gone-4.js isn\'t in the app.',
  ])
})
